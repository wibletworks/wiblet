import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,randomUUID} from 'node:crypto';
import {forms111} from '../../../internal/bridge/forms-pin.ts';
import {heldPlan,provisionTestOff,testLogin,testPlanMessage} from '../src/keeper-off.ts';
import {testOffRepository} from '../src/test-off-repository.ts';
import {requestAcquisition} from '../../../tools/plugin-sdk/acquisition.mts';

function fixture(missingVerifier){
  const {publicKey,privateKey}=generateKeyPairSync('ed25519');
  const pin={id:'forms',publisher:'wiblet-works',version:'1.1.1',digest:forms111};
  const issued=Math.floor(Date.now()/1000),sourcePin='d'.repeat(64);
  const review={installation:randomUUID(),site:'site',owner:'owner',database:randomUUID(),epoch:1,generation:2,
    admin:'admin',bridge:'bridge',ownerSpki:publicKey.export({format:'der',type:'spki'}).toString('base64url'),
    policy:1,sourcePin,pin,operations:['forms.read'],expires:issued+120};
  const source={kind:'local',path:'plugins/forms'}, entry={...pin,source,required:true};
  const host={readProjectPluginLock:()=>({format:1,plugins:[entry]}),inspectProjectPlugins:()=>({
    status:'ready',digest:'a'.repeat(64),activation:false,grants:false,missing:[],packages:[{
      ...entry,origin:'source',sourcePin,effectiveRequired:true,needs:[],action:'acquire-off'}]}),
    planProject:()=>({prepare:[{pin,needs:[]}]})};
  const input={scope:{site:'site',stage:'test',epoch:1,database:review.database,generation:1},inventory:[],
    configuredGit:[],captures:[{id:'forms',sourcePin,source,origin:'source',files:new Map([['example',Buffer.of(1)]])}]};
  const snapshot={input,repositories:new Map()};
  review.request=requestAcquisition(host,input,snapshot.repositories).identity;
  const systems={test:'7000000000000000001',production:'7000000000000000002',management:'7000000000000000003'};
  const plan={review,systems},controller=new AbortController(), signed=m=>sign(null,m,privateKey).toString('hex');
  const supervisor={plan,signal:controller.signal,trusted:publicKey,signature:signed(testPlanMessage(plan)),current:async()=>true};
  const log=[];
  let generation=1;
  const db={async query(sql,args){
    log.push(sql);
    if(sql.startsWith('SELECT rolname,') && sql.includes('FROM pg_authid r')){
      assert.match(sql,/rolpassword LIKE 'SCRAM-SHA-256\$%'/);
      assert.match(sql,/\) IS TRUE AS ok/);
      const rows=['off_writer','off_decider'].map(rolname=>({rolname,ok:rolname!==missingVerifier}));
      return {rows,command:'SELECT',rowCount:rows.length};
    }
    if(sql.startsWith('UPDATE plugin_off.stage'))generation++;
    const rows=sql.startsWith('SELECT record')?[]:[{ok:true,generation,seconds:issued,accepted:true,
      source_pins:{forms:sourcePin},owner_id:'owner',owner_spki:Buffer.from(review.ownerSpki,'base64url'),
      state:'pending-owner',issued,expires:issued+300}];
    return {rows,command:sql.split(' ')[0],rowCount:rows.length};
  },release(){log.push('release');}};
  const keeper={connect:async()=>db,provisionScram:async(_,role)=>log.push(role)};
  const auth={current:async()=>({id:'session',actor:'owner'}),site:async()=>'site',held:()=>({
    transact:async use=>use(async (sql,args)=>sql.includes('off_pending')?review.installation:
      args[4]==='status'?'empty':'recorded')})};
  return {supervisor,keeper,log,controller,signed,source:{host,snapshot,auth,open:keeper.connect}};
}

test('Keeper uses both restricted roles in one atomic setup without jobs or credentials',async()=>{
  const {supervisor,keeper,log}=fixture();
  await provisionTestOff(supervisor,keeper);
  assert.deepEqual(log.slice(-2),['COMMIT','release']);
  assert.equal(log.filter(q=>q.startsWith('CREATE ROLE')).length,2);
  assert.match(log.join('\n'),/pg_control_system/);
  for(const statement of log) assert.doesNotMatch(statement,/PASSWORD |^INSERT INTO plugin_off\.(job|receipt|package)\s*\(/);
});
for(const missing of ['off_writer','off_decider']){
  test('a missing SCRAM verifier for '+missing+' rolls back both roles',async()=>{
    const {supervisor,keeper,log}=fixture(missing);
    await assert.rejects(provisionTestOff(supervisor,keeper));
    assert.equal(log.filter(sql=>sql.startsWith('CREATE ROLE')).length,2);
    assert.ok(log.at(-3).includes('FROM pg_authid r'));
    assert.deepEqual(log.slice(-2),['ROLLBACK','release']);
    assert.ok(!log.includes('COMMIT'));
  });
}
test('signature pins systems and exact review before connection',()=>{
  for(const modify of [p=>p.review.policy++,p=>p.review.epoch++,p=>p.review.pin.version='1.1.0',
    p=>p.systems.test=p.systems.production,p=>p.review.operations.push('forms.move')]){
    const {supervisor}=fixture();
    modify(supervisor.plan);
    assert.throws(()=>heldPlan(supervisor));
  }
});
test('withdrawal during setup rolls back without publishing',async()=>{
  const {supervisor,controller,keeper,log}=fixture();
  keeper.provisionScram=async()=>controller.abort();
  await assert.rejects(provisionTestOff(supervisor,keeper));
  assert.deepEqual(log.slice(-2),['ROLLBACK','release']);
});
test('failed physical or login verification discards the connection',async()=>{
  const {supervisor,keeper,log}=fixture();
  (await keeper.connect()).query=async()=>({rows:[]});
  await assert.rejects(testLogin(supervisor,'off_writer',keeper.connect));
  assert.deepEqual(log,['release']);
});
test('real SDK signed intent through scripted SQL yields one stage binding, no automatic dispatch',async()=>{
  const {supervisor,source,signed,log,controller}=fixture();
  const pending=await testOffRepository(supervisor,source).prepare();
  const signature=signed(pending.message);
  const stage=await pending.record(signature);
  await assert.rejects(pending.record(signature));
  assert.equal(log.filter(q=>q.startsWith('INSERT INTO plugin_off.receipt')).length,1);
  controller.abort();
  await assert.rejects(stage.binding.connect());
  await assert.rejects(stage.freshDecider());
});

test('a wrong signature cannot reach reserve or open a second attempt',async()=>{
  const {supervisor,source,log,signed}=fixture();
  const pending=await testOffRepository(supervisor,source).prepare();
  await assert.rejects(pending.record('0'.repeat(128)));
  await assert.rejects(pending.record(signed(pending.message)));
  assert.ok(!log.some(q=>q.includes('reserve_test')));
});
test('independent signer, connection and stage required',async()=>{
  const {supervisor,source}=fixture();
  source.snapshot.input.scope.stage='production';
  assert.throws(()=>testOffRepository(supervisor,source));
  supervisor.trusted=fixture().supervisor.trusted;
  assert.throws(()=>heldPlan(supervisor));
});
