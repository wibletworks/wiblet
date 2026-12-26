import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,randomUUID} from 'node:crypto';
import {newPair,signed,newOnce} from '../../../internal/bridge/link.ts';
import {reviewFirstPlan} from '../src/claimed-plan.ts';
import {firstOwner} from '../src/claimed-test.ts';
import {testPlanMessage,type TestPlan} from '../../bridge/src/keeper-off.ts';
import {forms111} from '../../../internal/bridge/forms-pin.ts';
import {oneProof} from '../src/test-owner-signer.ts';

function operator(admin='admin'){
  const {publicKey,privateKey}=generateKeyPairSync('ed25519');
  const plan:TestPlan={systems:{management:'7000000000000000001',test:'7000000000000000002',production:'7000000000000000003'},
    review:{site:'private',installation:randomUUID(),database:randomUUID(),owner:'human',epoch:1,
      generation:1,policy:1,operations:['forms.read'],admin,bridge:'bridge',
      ownerSpki:publicKey.export({format:'der',type:'spki'}).toString('base64url'),
      sourcePin:'f'.repeat(64),request:'a'.repeat(64),expires:Math.floor(Date.now()/1000)+120,
      pin:{publisher:'wiblet-works',id:'forms',version:'1.1.1',digest:forms111}}};
  const r=plan.review,c=new AbortController();
  const supervisor={plan,signature:sign(null,testPlanMessage(plan),privateKey).toString('hex'),
    trusted:publicKey,signal:c.signal,async current(){return !c.signal.aborted;}};
  const delivery={receipt:{job:'5'.repeat(64),proof:'a'.repeat(64),request:r.request,sourcePin:r.sourcePin,generation:1},
    async prepareIntake(){assert.fail('premature intake');},async startOwnerHttps(){assert.fail('premature server');}};
  const ports={signal:c.signal,async connect(){assert.fail('premature database');}};
  const bound={supervisor,async review(d:unknown){
    const message=Buffer.from(JSON.stringify(d));
    const consume=oneProof(publicKey,message,Date.now()+5000);
    return {message,async approve(proof:Buffer){consume(proof);return d;}};
  }};
  return {r,delivery,c,supervisor,run:()=>firstOwner(bound as never,delivery as never,ports as never,
    {installationId:r.installation} as never,{} as never,{} as never)};
}
test('mismatched acquisition, missing first-intake support and lost pair stop before the server',async()=>{
  for(const edit of ['request','generation','sourcePin','noIntake','lost']){
    const t=operator();
    if(edit==='request')t.delivery.receipt.request='e'.repeat(64);
    if(edit==='generation')t.delivery.receipt.generation++;
    if(edit==='sourcePin')t.delivery.receipt.sourcePin='0'.repeat(64);
    if(edit==='noIntake')Reflect.deleteProperty(t.delivery,'prepareIntake');
    if(edit==='lost')t.c.abort();
    await assert.rejects(t.run());
  }
});
test('first approval is revision zero, inactive, bound to the exact receipt and rejects a foreign signer',async()=>{
  const t=operator(),review=await t.run();
  const d=JSON.parse(review.message.toString());
  assert.equal(d.action,'install-off');
  assert.equal(d.revision,0);
  assert.equal(d.active,null);
  assert.deepEqual(d.receipt,t.delivery.receipt);
  assert.equal(d.scope.database,t.r.database);
  assert.equal(d.scope.stage,'test');
  await assert.rejects(review.approve(sign(null,review.message,generateKeyPairSync('ed25519').privateKey)),/approval unavailable/);
});

test('paired startup binds the retained nonce and build, rejects wrong keys and requires a still-current policy',async()=>{
  const admin=newPair(),{r,delivery,c,supervisor}=operator(admin.public);
  const hash='1'.repeat(64);
  const snapshot={once:newOnce(),build:hash,forms:[{id:'question',digest:hash,address:'/-/forms/question/'+hash}]};
  let current=true;
  const access={signal:c.signal,async connect(){return {
    async query(){return {command:'SELECT',rows:[],rowCount:current?1:0};},release(){}};}};
  const request=()=>reviewFirstPlan(supervisor,{...delivery,async reviewVisitor(){return structuredClone(snapshot);}} as never,
    access,{form:'question',project:{compiler:'1.0.0',draw:hash,declarations:[]},
      release:{pin:r.pin,stage:'test',site:r.site,database:r.database,generation:1,candidate:'sha256:'+hash,
        schema:hash,binding:hash,layout:hash},proof:{socket:'/private/fixture.sock',expires:Date.now()+90000,
        leases:hash,selectors:[hash]},expires:Date.now()+60000});
  const first=await request();
  await assert.rejects(first.confirm(signed(newPair(),'ask',first.message)));
  await assert.rejects(first.confirm(signed(admin,'ask',first.message)));
  const second=await request();
  current=false;
  await assert.rejects(second.confirm(signed(admin,'ask',second.message)));
  current=true;
  const third=await request();
  snapshot.once=newOnce();
  await assert.rejects(third.confirm(signed(admin,'ask',third.message)));
  const last=await request();
  const result=await last.confirm(signed(admin,'ask',last.message));
  assert.equal(result.binding.once,snapshot.once);
  assert.equal(result.intake.build,hash);
  assert.equal(result.intake.decision.revision,1);
  assert.equal(result.intake.decision.active,null);
});
