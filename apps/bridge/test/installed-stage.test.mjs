import assert from 'node:assert/strict';
import test from 'node:test';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { signed, newOnce, newPair } from '../../../internal/bridge/link.ts';
import { sha256 } from '../../../internal/publishing/delivery.ts';
import { validatePlugins } from '../../../internal/plugin/validate.mts';
import { stageStore, installedOff, registerOff } from '../../../internal/plugin/store.mts';
import { ownerReview } from '../../../tools/plugin-sdk/off-transaction.mts';
import { requestAcquisition } from '../../../tools/plugin-sdk/acquisition.mts';
import { stageExchange } from '../../../tools/plugin-sdk/stage-receipt.mts';
import { inspectionFingerprint } from '../../../tools/plugin-sdk/paired-off.mts';
import { bindDispatch, installDecision } from '../../../tools/plugin-sdk/dispatch-owner.mts';
import { routeOff } from '../../../tools/plugin-sdk/off-dispatch.mts';
import { receivePluginOff } from '../src/stage-plugin.ts';
import { reachFile, selfFile } from '../src/folder.ts';

import { readdirSync, statSync, readFileSync } from 'node:fs';
import { installedStage } from '../src/installed-stage.ts';
import { runLive } from '../src/live.ts';
import { visitorBuild } from '../src/installed-visitor.ts';
import { form, email, long, line, date } from '../../../internal/publishing/form.ts';
import { mountedOwner } from '../../../tools/plugin-sdk/owner-mount.mts';

function fixturePackage(name){
  const root=join(import.meta.dirname,'../../../plugins',name);
  return new Map(readdirSync(root,{recursive:true}).filter(p=>statSync(join(root,p)).isFile())
    .map(p=>[p,readFileSync(join(root,p))]));
}

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(),'handoff-')), folder = join(root,'test');
  t.after(() => rm(root,{ recursive:true,force:true }));
  const files = fixturePackage('forms-1.1.1'), [pin] = validatePlugins([files]);
  assert.equal(pin.digest,'3fea2e6d39ebb402118eec70571c41c335d0af7847977817334847992f3d9a01');
  const source = {kind:'local',path:'plugins/forms-1.1.1'}, sourcePin = sha256('synthetic source');
  const entry = {...pin,source,required:true}, item = {...entry,sourcePin,origin:'source',action:'acquire-off',
    effectiveRequired:true,needs:[]};
  // Synthetic project inspection and database responses. Real acquisition review,
  // owner signature, reserved dispatcher, stage store, signed exchange and compiled visitor build.
  const host = { readProjectPluginLock:JSON.parse,
    inspectProjectPlugins:()=>({status:'ready',activation:false,grants:false,missing:[],digest:sha256('fixture'),packages:[item]}),
    planProject:maps=>({prepare:validatePlugins(maps).map(pin=>({pin,needs:[]}))}) };
  const site='garden', stage='test', database=randomUUID(), epoch=2, installation=randomUUID();
  const input={scope:{site,stage,database,epoch,generation:1},manifest:JSON.stringify({format:1,plugins:[entry]}),
    inventory:[],configuredGit:[],captures:[{id:pin.id,source,sourcePin,origin:'source',files}]};
  const repositories=new Map(), {identity:request}=requestAcquisition(host,input,repositories);
  const issued=Math.floor(Date.now()/1000), nonce=sha256(randomUUID());
  const job=sha256(JSON.stringify(['wiblet-test-intent/v1',installation,nonce,issued,request]));
  const {publicKey,privateKey}=generateKeyPairSync('ed25519'), owner={id:'jo',current:true,publicKey};
  const {message}=ownerReview(host,{input,repositories,owner,now:()=>issued,
    job:{id:job,request,issued,expires:issued+300,state:'pending-owner'}});
  const signature=sign(null,message,privateKey).toString('hex');
  const original={job,nonce,request,issued,input,repositories,signature};
  const spki=publicKey.export({format:'der',type:'spki'}), admin=newPair(), bridge=newPair();
  selfFile.keep(folder,{format:1,stage,epoch,key:bridge,admin:admin.public});
  reachFile.keep(folder,{format:1,stage,name:database,established:true,host:join(root,'test-pg'),port:5432,
    database:'wiblet_test',user:'wiblet_test_live',password:'unused'});
  const review={installation,site,database,owner:owner.id,epoch,generation:2,admin:admin.public,bridge:bridge.public,
    ownerSpki:spki.toString('base64url'),policy:3,sourcePin,request,pin,operations:['forms.read'],expires:issued+120};
  const fingerprint=inspectionFingerprint(review);
  const state={generation:'2',count:1,row:{job,issued:String(issued),expires:String(issued+300),state:'spent',
    proof:sha256(Buffer.concat([spki,Buffer.from(signature)])),packages:1,record:{...pin,source,sourcePin,state:'off'}}};
  const db=recordingStage(state,original);
  let claimed, active=true, writes=0;
  const proof=sign(null,installDecision(review,job),privateKey);
  const connect=async()=>{
    const session=await db.connect();
    return {...session,async query(sql,args){
      if(sql.includes('dispatch_test')) return active ? {rowCount:1,rows:[{proof,nonce:state.exchange?.once??null}]} : {rowCount:0,rows:[]};
      if(sql.includes('claim_test')){
        if(args.at(-1)){assert.equal(claimed,undefined);claimed=args.at(-2);}
        assert.equal(args.at(-2),claimed);
        return {rowCount:1,rows:[{claim:claimed}]};
      }
      return session.query(sql,args);
    }};
  };
  const binding={host,review,original,connect,ownerCurrent:async()=>true};
  const withPolicy=use=>use({number:3,seconds:60,age:()=>0});
  const controller=new AbortController();
  const stageOwner={binding,connection:{signal:controller.signal,current:async s=>active &&
    s.database===database && s.epoch===epoch && s.job===job && s.fingerprint===fingerprint},
    freshDecider:async()=>assert.fail('unexpected owner write')};
  const mounted=mountedOwner(stageOwner);
  t.after(mounted.close);
  const dispatch=bindDispatch(mounted.off,{folder,withPolicy,ready:async()=>true,write:async(...args)=>{
    writes++; return receivePluginOff(...args);
  }});
  const envelope=(key,word,value)=>{
    const text=JSON.stringify(value);
    return {text,signature:signed(key,word,text)};
  };
  const once=newOnce(), ask=envelope(admin,'ask',{format:1,stage,epoch,moment:newOnce(),once,call:'plugins.installOff',
    given:{stage,action:'install-off',owner:owner.id,pin,files:[...files].map(([path,data])=>[path,data.toString('base64')])}});
  const reserve=()=>stageExchange(host,connect,review,original,{mode:'reserve',ask});
  const install=()=>routeOff(dispatch,'plugins.installOff',ask.text,ask.signature);
  const answer=envelope(bridge,'answer',{format:1,once,moment:newOnce(),value:{...pin,state:'off'}});
  const confirm=()=>stageExchange(host,connect,review,original,{mode:'confirm',ask,answer});
  const declare=(id,fields)=>form(id,{to:'forms.send',fields,
    privacy:files.get('site/'+id+'.ts.example').toString().match(/^const privacy = '([^']+)'$/m)[1]});
  const project={compiler:'1.0.0',draw:sha256('draw'),declarations:[
    declare('enquiry',{name:line('Your name'),from:email('Email'),message:long('Message'),day:date('Which day?')}),
    declare('question',{from:email('Where can we reply?'),message:long('What would you like to know?')})]};

  const pair={stage,owner:owner.id,admin:admin.public,bridge:bridge.public,epoch};
  const build=visitorBuild(pair,{ask,answer},files,new Map(files),project);
  const approved={...pair,installation,site,database,policy:3,once,generation:8,
    candidate:'sha256:'+sha256('page'),build:build.snapshot.digest};
  const managementStore=await stageStore(root);
  await registerOff(managementStore,files,pin);
  const held={owner:stageOwner,folder,managementStore,
    receipt:{job,request,proof:state.row.proof,generation:2,sourcePin}};
  return {pin,folder,source:held,reserve,install,confirm,approved,project,state,controller,writes:()=>writes};
}

function recordingStage(state, original) {
  const trace = [], statements = [];
  const connect = async () => {
    let pending = structuredClone(state.exchange);
    return {
    async query(sql, params) {
      statements.push(sql);
      const command = sql.includes('exchange_test') ? 'exchange' : sql.includes('inspect_test') ? 'fence' : sql.includes('plugin_off.job') ? 'metadata' : sql.split(' ')[0];
      trace.push(command);
      if (state.fail === command) throw Error('PRIVATE_FIXTURE_MARKER');
      if (command === 'fence') {
        state.fence = params;
        return { rowCount: 1, rows: [{ generation: state.generation }] };
      }
      if (command === 'metadata') {
        state.params = params;
        return { rowCount: state.count, rows: [structuredClone(state.row)] };
      }
      if (command === 'exchange') {
        const [job, proof, mode, once, asked, askSig, positions, answered, answerSig] = params.slice(13);
        if (job !== original.job || proof !== state.row.proof) throw Error('Wrong binding');
        const record = { once, asked, askSig, positions, answered, answerSig };
        if (mode === 'reserve') {
          if (pending) return { rowCount: 1, rows: [{ exchange: null }] };
          pending = record;
        } else if (mode === 'confirm' && pending?.once === once && !pending.answerSig) {
          pending = { ...pending, answered, answerSig };
        }
        return { rowCount: 1, rows: [{ exchange: pending }] };
      }
      if (command === 'COMMIT') {
        state.exchange = pending;
        if (state.fail === 'lost') throw Error('Lost acknowledgement');
      }
      return { command };
    },
    release(discard) {
      trace.push(discard ? 'discard' : 'release');
      if (state.fail === 'discard') throw Error('PRIVATE_FIXTURE_MARKER');
    },
    };
  };
  return { connect, trace, statements };
}

async function delivered(t) {
  const f=await fixture(t);
  assert.ok(await f.reserve());
  assert.deepEqual(await f.install(),{...f.pin,state:'off'});
  assert.ok(await f.confirm());
  return f;
}

test('private owner requires Test alone before any listener starts', async()=>{
  for(const [stage,options] of [['production',{}],['dev',{}],['test',{visitors:'unused'}],['test',{acts:{extra:{}}}]])
    await assert.rejects(runLive(stage,'unused','unused',{owner:{},...options}),/private Test/);
});

test('reserved paired OFF delivery requires both signatures and a confirmed transaction',async t=>{
  const f=await fixture(t);
  await assert.rejects(f.install());
  assert.equal(f.writes(),0);
  assert.ok(await f.reserve());
  await f.install();
  await assert.rejects(installedStage(f.source));
  assert.ok(await f.confirm());
  const result=await installedStage(f.source);
  t.after(result.close);
  assert.deepEqual(await result.ports.disk(f.pin),{...f.pin,state:'off'});
  const anchor=await result.ports.anchor();
  assert.equal(anchor.inventory,2);
  assert.equal(await result.ports.exchange({mode:'read',async compare(data){
    return data.receipt.proof===f.source.receipt.proof && data.ask.signature===anchor.ask &&
      data.answer.signature===anchor.answer;
  }}),true);
  f.state.fail='ROLLBACK';
  await assert.rejects(result.ports.exchange({mode:'read',compare:()=>assert.fail()}));
  await assert.rejects(installedStage(f.source));
  assert.equal(f.writes(),1);
});

test('confirmed copies plus the same restricted intake transaction hold and current owner',async t=>{
  const f=await delivered(t), result=await installedStage(f.source);
  t.after(result.close);
  const a=f.approved, hold=result.visitor(a,f.project);
  let admitted=true;
  const db={async query(sql,args){
    assert.match(sql,/SELECT form_receipts.hold/);
    assert.match(sql,/form_receipts.hold_install/);
    const anchor=await result.ports.anchor();
    assert.deepEqual(args,[a.site,a.database,a.generation,a.candidate,a.policy,a.build,a.once,a.installation,a.epoch,a.owner,
      f.source.receipt.job,f.source.receipt.proof,anchor.fingerprint,anchor.ask,anchor.answer,anchor.inventory]);
    return {rowCount:1,rows:[{admitted}]};
  }};
  const value=await hold(db);
  assert.deepEqual(value.stage,value.management);
  assert.deepEqual(value.binding,a);
  value.stage.clear();
  assert.ok((await hold(db)).stage.size);
  for(const changes of [{stage:'prod'},{database:randomUUID()},{site:'another'},{admin:a.bridge},{policy:2}])
    assert.throws(()=>result.visitor({...a,...changes},f.project));
  for(const changes of [{once:newOnce()},{build:sha256('other')}])
    await assert.rejects(result.visitor({...a,...changes},f.project)(db));
  admitted=false;
  await assert.rejects(hold(db));
  await assert.rejects(hold({async query(){f.controller.abort();return {rowCount:1,rows:[{admitted:true}]};}}));
  await assert.rejects(result.ports.anchor());
});

test('receipt substitution, shared root, changed bytes and closed lifetime refuse',async t=>{
  const f=await delivered(t), s=f.source;
  await assert.rejects(installedStage({...s,receipt:{...s.receipt,proof:sha256('wrong')}}));
  await assert.rejects(installedStage({...s,managementStore:join(f.folder,'plugins')}));
  const first=await installedStage(s);
  first.close();
  await assert.rejects(first.ports.disk(f.pin));
  const file=join(s.managementStore,'off-'+f.pin.digest,'plugin.json');
  await chmod(file,0o600);
  await writeFile(file,'{}');
  await assert.rejects(installedStage(s));
  assert.deepEqual(await installedOff(join(f.folder,'plugins')),[{...f.pin,state:'off'}]);
});

test('old immutable Forms archive survives a fresh 1.1.1 install conflict',async t=>{
  const f=await fixture(t), store=await stageStore(f.folder), files=fixturePackage('forms');
  const [old]=validatePlugins([files]);
  const prior=await registerOff(store,files,old);
  assert.notEqual(prior.version,'1.1.1');
  assert.ok(await f.reserve());
  await assert.rejects(f.install());
  assert.deepEqual(await installedOff(store),[prior]);
});

test('open approval must bind the exact exchange nonce, receipt, Test scope and approved release',async t=>{
  const f=await delivered(t), result=await installedStage(f.source);
  t.after(result.close);
  const {generation,candidate,policy,build,once,installation,epoch,site,database}=f.approved;
  const message='synthetic supervised message', pin=f.pin;
  const plan={message,installation,epoch,policy,release:{generation,candidate,site,database,stage:'test',pin}};
  const decision={scope:result.scope,receipt:f.source.receipt,pin,action:'switch',release:{generation,bundle:sha256(message)}};
  const approval={action:'open-submissions',decision,candidate,policy,build,once,expires:Date.now()+60000};
  let held=approval;
  const host=result.supervise({signal:f.controller.signal,plan:()=>plan,current:async()=>held});
  assert.deepEqual(await host.current(),approval);
  for(const delta of [{once:newOnce()},{policy:policy+1},{decision:{...decision,receipt:{}}},
    {decision:{...decision,scope:{...result.scope,stage:'production'}}}]){
    held={...approval,...delta};
    await assert.rejects(host.current());
  }
  held=approval;
  plan.message+=' changed';
  await assert.rejects(host.current());
  result.close();
  held={...approval,action:'close-submissions'};
  assert.deepEqual(await host.current(),held);
});
