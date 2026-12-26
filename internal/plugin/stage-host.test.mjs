import {layoutLocks} from '../../apps/bridge/src/layout-locks.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { changePackage, withPackageLease } from './stage-host.mts';

const hash = text => createHash('sha256').update(text).digest('hex');
const pins = [
  ['1.1.0','c1e4a7f7e38dade6490591c469d8a19ac4aaf21576552f94fbeac22d8d402341'],
  ['1.1.1','3fea2e6d39ebb402118eec70571c41c335d0af7847977817334847992f3d9a01']
];
const copy = structuredClone;

// Scripted transaction driver only. The separate PG harness checks SQL and locks.
function fixture(ownerSpki='fixture') {
  const scope = { installation:randomUUID(),site:'garden',stage:'test',database:randomUUID(),epoch:2,
    owner:'owner',ownerSpki,publisher:'wiblet-works',id:'forms' };
  const f = { state:{ stamp:{ scope,revision:0,active:null },witness:null,changes:[] },
    fail:'',trace:[],closed:0,visits:0,exchanges:0 };
  const make = (i,action,generation=0) => {
    const [version,digest] = pins[i];
    const pin = { id:scope.id,publisher:scope.publisher,version,digest };
    const receipt = { job:hash('job'+i),request:hash('request'+i),generation:2+i,proof:hash('proof'+i),sourcePin:hash('source'+i) };
    const decision = { ...copy(f.state.stamp),pin,receipt,action };
    let witness = null;
    if (['switch','rollback'].includes(action)) {
      decision.release = { generation,bundle:hash('release'+generation) };
      witness = { receipt:randomUUID(),ref:randomUUID(),number:'1',digest:hash('question'),
        candidate:'sha256:'+hash('candidate'),schema:hash('schema'),layout:hash('layout'),policy:2,
        bindingHash:hash('binding'),authorityHash:hash('grant') };
    }
    return { decision,witness };
  };
  const connect = async () => {
    let state = copy(f.state);
    return {
      release(destroy) { assert.equal(destroy,true); f.closed++; },
      async query(sql,p=[]) {
        const command = sql.split(' ')[0];
        f.trace.push(sql);
        const result = (...rows) => ({command,rows,rowCount:rows.length});
        if (sql.startsWith('SELECT h.stamp')) return p[2]===state.stamp.revision ?
          result({ stamp:copy(state.stamp),witness:copy(state.witness),xid:'17' }) : result();
        if (sql.startsWith('SELECT revision')) return result(...state.changes);
        if (sql.startsWith('INSERT INTO plugin_ops.current_release')) {
          assert.match(sql,/current_database\(\)='wiblet_test'/);
          assert.doesNotMatch(sql,/ON CONFLICT/);
          if(state.release)return result();
          state.release=copy(p);
          return result({generation:p[2]});
        }
        if(sql.startsWith('UPDATE plugin_ops.current_release')){
          assert.match(sql,/NOT r.enabled/);
          assert.match(sql,/r.high_water/);
          assert.match(sql,/package_trial.abandoned/);
          assert.match(sql,/r.generation<\$3/);
          if(state.intake||state.closed?.length!==1||state.release[2]!==p[11]||p[2]<=p[11]||
              p[3]===state.release[3]||p[12]!==JSON.parse(state.proof[1])[5].first)return result();
          state.release=copy(p.slice(0,11));
          return result({generation:p[2]});
        }
        if(sql.startsWith('INSERT INTO plugin_ops.grants')){
          state.grant=copy(p);
          return result({generation:p[0]});
        }
        if(sql.startsWith('INSERT INTO package_trial.first_intake')){
          state.proof=copy(p);
          return result({generation:p[0]});
        }
        if (sql.startsWith('INSERT INTO form_receipts.intake')) {
          if (f.fail==='late' || state.intake) return result();
          state.intake=copy(p[2]);state.openArgs=copy(p);
          return result({generation:p[1]});
        }
        if (sql.startsWith('UPDATE form_receipts.intake')) {
          if(!state.intake)return result();
          const generation=state.intake.release.generation;
          if(p.length===9){
            if(generation!==p[1]||JSON.stringify(p.slice(3))!==JSON.stringify(state.openArgs.slice(2,8)))return result();
          }else if(p.length===2&&typeof p[1]==='object'){
            if(p[1].job!==state.intake.receipt.job)return result();
          }else if(generation!==p[1])return result();
          (state.closed??=[]).push(copy({generation,release:state.release,proof:state.proof,grant:state.grant}));
          state.intake=null;return result({generation:p[1]});
        }
        if (sql.startsWith('INSERT')) {
          state.changes.push({ revision:p[1],turn:copy(p[2]) });
          return { command,rowCount:1,rows:[] };
        }
        if (sql.startsWith('UPDATE')) {
          if (f.fail==='cas') return result();
          state.stamp=copy(p[3]); state.witness=copy(p[4]);
          return { command,rowCount:1,rows:[] };
        }
        if (sql.startsWith('SELECT 1 FROM plugin_off')) return f.fail==='owner' ? result() : result({});
        if (sql.startsWith('SELECT 1 WHERE plugin_control.hold_witness')) {
          sql=layoutLocks('p_test_'+'a'.repeat(40));
          assert.match(sql,/NOT i.closed/);
          assert.match(sql,/i.expires>floor/);
          if(state.closed?.some(old=>old.generation===p[2]))return result();
          assert.match(sql,/JOIN form_receipts.pending/);
          assert.match(sql,/JOIN plugin_ops.journal/);
          assert.match(sql,/JOIN notice_trial.forms_received/);
          assert.doesNotMatch(sql,/e.message|question_trial/);
          f.visits++;
          assert.equal(p[4],f.expectedPin);
          assert.equal(p[2],f.expectedGeneration);
          return f.fail==='visitor' || (f.fail==='expiry' && f.visits===2) ? result() : result({});
        }
        if (sql.startsWith('SELECT 1 WHERE')) return f.fail==='xid' ? result() : result({});
        if (command==='COMMIT') {
          f.state=state;
          if (f.fail==='lost') throw Error('lost');
        } else assert.ok(['BEGIN','SET','ROLLBACK'].includes(command));
        return result();
      }
    };
  };
  function host(held) {
    let count = 0;
    return { connect,signal:new AbortController().signal,
      current:async()=> f.fail==='revoke' && ++count===2 ? undefined : copy(held),
      anchor:async()=>({ inventory:held.decision?.action==='install-off' ? held.decision.receipt.generation : 3,
        fingerprint:hash('approved'),ask:'a'.repeat(86),answer:'b'.repeat(86) }),
      question:()=>({digest:hash('question')}),
      plan(){
        const {pin,release}=held.decision ?? held.stamp.active;
        const {candidate,schema,layout,policy}=held.witness;
        return { installation:scope.installation,epoch:scope.epoch,policy,message:'release'+release.generation,
          release:{ stage:'test',database:scope.database,site:scope.site,generation:release.generation,
            pin:f.fail==='pin' ? {...pin,version:'1.1.0'} : pin,candidate,schema,layout,binding:'binding' } };
      },
      disk:async pin=>({ ...pin,state:'off',...f.fail==='disk' && {digest:hash('drift')} }),
      async exchange({mode,compare}) {
        f.exchanges++;
        assert.equal(mode,'read');
        const { receipt,pin } = held.decision;
        const { sourcePin,generation,job,request,proof } = receipt;
        const { site,stage,database,epoch,owner,ownerSpki } = scope;
        const passed = await compare({
          stage:{ site,stage,database,epoch,owner,ownerSpki,generation,sourcePin,active:true },
          job:{ job,request,epoch,owner,state:'spent',generation:generation-1 },
          receipt:{ job,request,generation,proof,packages:1 },
          installed:{ ...pin,sourcePin,job,state:'off' },
          ask:{text:'private',signature:'a'.repeat(86)},answer:{text:'private',signature:'b'.repeat(86)}
        });
        return passed && f.fail!=='exchange';
      }
    };
  }
  function apply(turn) {
    f.expectedPin = turn.decision.pin.digest;
    f.expectedGeneration = turn.decision.release?.generation;
    return changePackage(host(turn),turn.decision);
  }
  function lease(read=()=>Promise.resolve('authorized')) {
    const { stamp,witness } = f.state;
    f.visits=0;
    f.expectedPin=stamp.active?.pin.digest;
    f.expectedGeneration=stamp.active?.release.generation;
    return withPackageLease(host({stamp,witness}),stamp,read);
  }
  return Object.assign(f,{make,apply,lease,host});
}

test('rebuild from committed turns only, retain copies and require a new release for rollback',async()=>{
  const f=fixture();
  await f.apply(f.make(0,'install-off'));
  await assert.rejects(f.lease());
  await f.apply(f.make(0,'switch',7));
  await f.apply(f.make(1,'install-off'));
  assert.equal(f.state.stamp.active.pin.version,'1.1.0');
  const stale=f.make(0,'withdraw');
  await f.apply(f.make(1,'switch',8));
  assert.equal(f.state.stamp.active.pin.version,'1.1.1');
  assert.equal(await f.lease(),'authorized');
  await assert.rejects(f.apply(stale));
  await assert.rejects(f.apply(f.make(0,'rollback',7)));
  await f.apply(f.make(0,'rollback',9));
  assert.equal(f.exchanges,2);
  assert.equal(f.state.stamp.active.pin.version,'1.1.0');
  assert.ok(!JSON.stringify(f.state).includes('private'));
  f.fail='disk';
  await f.apply(f.make(0,'withdraw'));
  assert.equal(f.state.stamp.active,null);
  assert.equal(f.state.witness,null);
  await assert.rejects(f.lease());
  f.fail='';
  await assert.rejects(f.apply(f.make(0,'rollback',10)));
});

test('confirmation, grant, disk, session, xid and CAS failure leave no partial turn',async()=>{
  const f=fixture();
  for (const fail of ['exchange','owner','cas','revoke','disk','xid']) {
    f.fail=fail;
    await assert.rejects(f.apply(f.make(1,'install-off')));
    assert.equal(f.state.changes.length,0);
    assert.equal(f.trace.at(-1),'ROLLBACK');
  }
  f.fail='';
  await f.apply(f.make(1,'install-off'));
  f.fail='visitor';
  await assert.rejects(f.apply(f.make(1,'switch',1)));
  assert.equal(f.state.stamp.active,null);
  assert.equal(f.state.changes.length,1);
  f.fail='';
  await f.apply(f.make(1,'switch',1));
  for (const fail of ['expiry','disk','revoke','xid','pin']) {
    f.fail=fail;
    await assert.rejects(f.lease());
    assert.equal(f.trace.at(-1),'ROLLBACK');
  }
  assert.equal(f.closed,14);
});

test('lost COMMIT reply requires reconciliation and stale requests cannot append again',async()=>{
  const f=fixture(), command=f.make(1,'install-off');
  f.fail='lost';
  await assert.rejects(f.apply(command),/Reconcile/);
  assert.equal(f.trace.at(-1),'COMMIT');
  f.fail='';
  await assert.rejects(f.apply(command));
  await f.apply(f.make(1,'install-off'));
  assert.equal(f.state.changes.length,1);
  assert.equal(f.state.stamp.revision,1);
});

test('late grant expiry discards the tentative switch, wrong stage and mismatched receipt close',async()=>{
  const f=fixture();
  await f.apply(f.make(1,'install-off'));
  const choice=f.make(1,'switch',3);
  f.fail='expiry';
  await assert.rejects(f.apply(choice));
  assert.equal(f.state.stamp.active,null);
  assert.equal(f.state.changes.length,1);
  f.fail='';
  const altered=copy(choice);
  altered.decision.receipt.proof=hash('other');
  await assert.rejects(f.apply(altered));
  const wrong=copy(choice);
  wrong.decision.scope.stage='production';
  await assert.rejects(f.apply(wrong));
  assert.equal(f.state.stamp.active,null);
});

// Optional local, exact SDK archive only. No network or database. This case
// uses real SDK signatures and package files, with scripted PostgreSQL replies.
if (process.env.WIBLET_STAGE_SDK_ARCHIVE==='1') test('signed exchange only confirms OFF after SDK success',async t=>{
  const { pathToFileURL }=await import('node:url');
  const { join }=await import('node:path');
  const { tmpdir }=await import('node:os');
  const { mkdtemp,rm,mkdir,chmod,cp }=await import('node:fs/promises');
  const { installOff,installedOff }=await import('./store.mts');
  const {execFileSync}=await import('node:child_process');
  const tree=await mkdtemp(join(tmpdir(),'sdk-source-'));
  t.after(()=>rm(tree,{recursive:true,force:true}));
  const archive=execFileSync('git',['archive','ada0311aa006a203e16691967d76376c774e4ce8',
    'tools/plugin-sdk','internal','apps/bridge/src','apps/server/src'],{
    env:{...process.env,GIT_NO_LAZY_FETCH:'1'},maxBuffer:64*1024*1024});
  execFileSync('tar',['-xf','-','-C',tree],{input:archive});
  const sdk=join(tree,'tools/plugin-sdk');
  const load=name=>import(pathToFileURL(join(sdk,name)));
  const {formsStart,formsStartMessage}=await load('../../internal/bridge/forms-start.ts');
  const {newPair,signed}=await load('../../internal/bridge/link.ts');
  // A real signed release still needs central support for this exact version.
  const admin=newPair(),bridge=newPair();
  for(const [version,digest] of pins) {
    const base={installation:randomUUID(),socket:join(tree,'t.sock'),epoch:1,admin:admin.public,bridge:bridge.public,
      release:{stage:'test',site:'garden',database:randomUUID(),generation:3,candidate:'sha256:'+hash('candidate'),
        schema:hash('schema'),binding:hash('binding'),layout:hash('layout'),
        pin:{id:'forms',publisher:'wiblet-works',version,digest}}};
    const plan={policy:2,expires:Date.now()+60000,leases:hash('leases'),selectors:['a','b','c','d'].map(hash)};
    const link={...base,forms:{...plan,signature:signed(admin,'ask',formsStartMessage(base,plan))}};
    if(version==='1.1.0') assert.deepEqual(formsStart(link),plan);
    else assert.throws(()=>formsStart(link),/Unapproved Forms startup/);
  }
  const {stageFixture,recordingStage}=await load('stage-fixture.mjs');
  const {stageExchange}=await load('stage-receipt.mts');
  const {inspectionFingerprint}=await load('paired-off.mts');
  const {host,state,review,original,exchange}=stageFixture();
  const {connect}=recordingStage(state,original);
  const act=action=>stageExchange(host,connect,review,original,action);
  const {ask,answer}=exchange();
  const {installation,site,database,epoch,owner,ownerSpki,pin,request,generation,sourcePin}=review;
  const scope={installation,site,stage:'test',database,epoch,owner,ownerSpki,id:pin.id,publisher:pin.publisher};
  const root=await mkdtemp(join(tmpdir(),'transition-exchange-')), dir=join(root,'store'), source=join(root,'package');
  t.after(()=>rm(root,{recursive:true,force:true}));
  await mkdir(dir,{mode:0o700});
  await cp(join(sdk,'harbor/plugins/inquiries'),source,{recursive:true});
  await chmod(source,0o700);
  const f=fixture();
  f.state.stamp.scope=scope;
  const receipt={job:original.job,request,generation,proof:state.row.proof,sourcePin};
  const decision={...f.state.stamp,action:'install-off',pin,receipt};
  const bound={...f.host({decision,witness:null}),exchange:act,disk:async()=>(await installedOff(dir))[0],
    anchor:async()=>({inventory:generation,fingerprint:inspectionFingerprint(review),
      ask:ask.signature,answer:answer.signature})};
  assert.equal(await act({mode:'reserve',ask}),true);
  await installOff(dir,source,pin.digest);
  await assert.rejects(changePackage(bound,decision));
  assert.equal(await act({mode:'confirm',ask,answer}),true);
  const signature=state.exchange.answerSig;
  state.exchange.answerSig='invalid';
  await assert.rejects(changePackage(bound,decision));
  state.exchange.answerSig=signature;
  assert.deepEqual(await changePackage(bound,decision),{scope,revision:1,active:null});
  assert.equal(f.state.changes.length,1);
});

test('ordinary manual uses the approved Forms 1.1.1 selection only while its visitor lease holds', async t => {
  const { installedTestForms } = await import('../../apps/server/src/forms-stage.ts');
  const { chmod, cp, mkdir, mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { installOff } = await import('./store.mts');
  const root = await mkdtemp(join(tmpdir(),'forms-reader-'));
  t.after(() => rm(root,{ recursive:true, force:true }));
  const store = join(root,'store'), source = join(root,'source');
  await mkdir(store,{ mode:0o700 });
  await cp(new URL('../../plugins/forms-1.1.1/',import.meta.url),source,{ recursive:true });
  await chmod(source,0o700);
  const f = fixture(), scope = f.state.stamp.scope;
  const create = held => installedTestForms({ store,scope,host:f.host(held),selected:async()=>copy(f.state.stamp) });
  const record = turn => {
    f.expectedPin = turn.decision.pin.digest;
    f.expectedGeneration = turn.decision.release?.generation;
    return create(turn).record(turn.decision);
  };
  const read = () => create({stamp:f.state.stamp,witness:f.state.witness}).manual.owner(async ()=>'t',scope.site,'test','owner',({catalogue,pin}) =>
    catalogue.read({ site:scope.site,stage:'test',locale:'en',audiences:['maintainer'],grants:[pin] },
      'wiblet-works/forms/use/en'));
  await assert.rejects(record(f.make(1,'install-off')),/Reviewed package unavailable/);
  const off = await installOff(store,source,pins[1][1]);
  assert.equal(off.state,'off');
  await assert.rejects(record(f.make(0,'install-off')),/approval mismatch/);
  f.fail='exchange';
  await assert.rejects(record(f.make(1,'install-off')));
  f.fail='';
  await record(f.make(1,'install-off'));
  assert.equal(await read(),undefined);
  await record(f.make(1,'switch',7));
  assert.equal((await read()).version,'1.1.1');
  f.fail='visitor';
  await assert.rejects(read());
  f.fail='';
  await record(f.make(1,'withdraw'));
  assert.equal(await read(),undefined);
});

test('only a distinct owner decision can open Test intake before a visitor, without granting reads',async()=>{
  const {changeIntake}=await import('./stage-host.mts');
  const f=fixture();
  await f.apply(f.make(1,'install-off'));
  const selection=f.make(1,'switch',7);
  const {decision,witness}=selection;
  const approval={action:'open-submissions',decision,candidate:witness.candidate,
    policy:witness.policy,build:hash('compiled'),once:'a'.repeat(24),expires:Date.now()+60000};
  const authorized=f.host(approval);
  authorized.plan=f.host(selection).plan;
  await assert.rejects(changeIntake(f.host(selection),approval));
  await assert.rejects(changeIntake(authorized,{...approval,policy:4}));
  await assert.rejects(changePackage(authorized,decision));
  f.fail='late';
  await assert.rejects(changeIntake(authorized,approval));
  f.fail='';
  const before=copy(f.state.stamp);
  assert.deepEqual(await changeIntake(authorized,approval),before);
  assert.equal(f.visits,0);
  assert.deepEqual(f.state.intake,decision);
  assert.equal(f.state.stamp.active,null);
  await assert.rejects(f.lease());
  await assert.rejects(changeIntake(authorized,approval));
  f.fail='visitor';
  await assert.rejects(f.apply(selection));
  assert.equal(f.state.stamp.active,null);
  f.fail='';
  const close={...approval,action:'close-submissions'};
  await changeIntake(f.host(close),close);
  assert.equal(f.state.intake,null);
  assert.deepEqual(f.state.stamp,before);
});

test('first intake binds only the fresh OFF receipt, signed website and visitor grant',async()=>{
  const {firstIntent}=await import('./first-intake.mts');
  const {provisionIntake}=await import('./stage-host.mts');
  const {generateKeyPairSync,sign}=await import('node:crypto');
  const keys=generateKeyPairSync('ed25519');
  const f=fixture(keys.publicKey.export({type:'spki',format:'der'}).toString('base64url'));
  await f.apply(f.make(1,'install-off'));
  const selection=f.make(1,'switch',7),{decision,witness}=selection;
  const intake={action:'open-submissions',decision,candidate:witness.candidate,policy:witness.policy,
    build:hash('compiled'),once:'a'.repeat(24),expires:Date.now()+60000};
  const host=f.host(intake);
  const plan=f.host(selection).plan();
  plan.release.binding=hash('binding');
  host.plan=()=>copy(plan);
  const anchor=await host.anchor(),key=new Uint8Array(32).fill(7);
  const website={source:hash('site'),generation:7,bundle:hash('copy'),candidate:'c-1',
    digest:'sha256:'+hash('candidate'),approval:'1',policy:'p1'};
  const make=(input=intake,web=website,form='question')=>firstIntent(input,plan,anchor,web,form,witness.digest,key);
  const {message,grant}=make();
  assert.ok(!message.includes(grant));
  assert.notEqual(make(intake,{...website,approval:'2'}).message,message);
  assert.throws(()=>make(intake,{...website,generation:1}));
  assert.throws(()=>make(intake,{...website,digest:'sha256:'+hash('other')}));
  assert.notEqual(make(intake,website,'enquiry').message,message);
  assert.notEqual(make({...intake,decision:{...decision,receipt:{...decision.receipt,proof:hash('different')}}}).message,message);
  for(const changed of [{expires:0},{expires:Date.now()+900000},{action:'close-submissions'},
    {decision:{...decision,revision:2}},{decision:{...decision,scope:{...decision.scope,stage:'production'}}},
    {decision:{...decision,active:{}}},{decision:{...decision,action:'rollback'}}])
    assert.throws(()=>make({...intake,...changed}));
  intake.first=hash(message);
  assert.equal(make().message,message);
  const before=copy(f.state);
  f.trace.length=0;
  await assert.rejects(provisionIntake(host,intake,{key,form:'question',website,signature:'0'.repeat(128),
    message:JSON.stringify(['wiblet-owner-decision/v1','lease','test','open-submissions',Date.now(),intake]),
    async current(){assert.fail('no unapproved release');}}));
  assert.equal(f.trace.at(-1),'ROLLBACK');
  assert.ok(!f.trace.some(sql=>sql.startsWith('INSERT')||sql.startsWith('UPDATE')));
  assert.deepEqual(f.state,before);

  const envelope=JSON.stringify(['wiblet-owner-decision/v1','lease','test','open-submissions',Date.now()+30000,intake]);
  const initial={form:'question',website,key,message:envelope,
    signature:sign(null,Buffer.from(envelope),keys.privateKey).toString('hex'),async current(){}};
  f.fail='late';
  await assert.rejects(provisionIntake(host,intake,initial));
  assert.deepEqual(f.state,before);
  f.fail='';
  let checks=0;
  await assert.rejects(provisionIntake(host,intake,{...initial,async current(){if(++checks===2)throw Error('lost');}}));
  assert.deepEqual(f.state,before);
  assert.deepEqual(await provisionIntake(host,intake,initial),before.stamp);
  assert.deepEqual(f.state.grant,[7,grant,intake.expires]);
  assert.equal(f.state.stamp.active,null);
  assert.equal(f.state.witness,null);
  assert.equal(f.state.changes.length,1);
  await assert.rejects(f.lease());
  await assert.rejects(provisionIntake(host,intake,initial));
  f.fail='visitor';
  await assert.rejects(f.apply(selection));

  f.fail='';
  const {changeIntake}=await import('./stage-host.mts');
  const close={...intake,action:'close-submissions'};
  const altered={...close,build:hash('wrong')};
  await assert.rejects(changeIntake(f.host(altered),altered));
  assert.deepEqual(await changeIntake(f.host(close),close),before.stamp);
  assert.equal(f.state.intake,null);
  assert.equal(f.state.closed.length,1);
  const archived=copy(f.state.closed[0]);
  await assert.rejects(changeIntake(f.host(close),close));
  // This visitor query would otherwise succeed, including a committed receipt.
  await assert.rejects(f.apply(selection));
  assert.equal(f.state.stamp.active,null);
  assert.equal(f.state.changes.length,1);

  async function retry(generation,prior){
    const next=f.make(1,'switch',generation);
    next.witness.candidate='sha256:'+hash('new'+generation);
    const input={...intake,decision:next.decision,candidate:next.witness.candidate,
      replaces:{generation:prior.generation,first:prior.first}};
    delete input.first;
    const approved=f.host(input);
    const signed=f.host(next).plan();
    signed.release.binding=hash('binding');
    approved.plan=()=>copy(signed);
    const updated={...website,candidate:'c-'+generation,generation,digest:input.candidate};
    input.first=hash(firstIntent(input,signed,anchor,updated,'question',witness.digest,key).message);
    const message=JSON.stringify(['wiblet-owner-decision/v1','lease','test','open-submissions',Date.now()+30000,input]);
    const proof={...initial,website:updated,message,signature:sign(null,Buffer.from(message),keys.privateKey).toString('hex')};
    await provisionIntake(approved,input,proof);
    return {input,next};
  }
  await assert.rejects(retry(7,{generation:7,first:intake.first}));
  await assert.rejects(retry(8,{generation:7,first:hash('not this attempt')}));
  const {input,next}=await retry(8,{generation:7,first:intake.first});
  assert.deepEqual(f.state.closed,[archived]);
  assert.equal(f.state.stamp.active,null);
  assert.equal(f.state.grant[0],8);
  assert.notEqual(f.state.grant[1],grant);
  await assert.rejects(f.apply(selection));
  f.fail='visitor';
  await assert.rejects(f.apply(next));
  f.fail='';
  const stop={...input,action:'close-submissions'};
  await changeIntake(f.host(stop),stop);
  await assert.rejects(retry(9,{generation:8,first:input.first}));
  assert.equal(f.state.closed.length,2);
  await assert.rejects(f.apply(next));
  await f.apply(f.make(1,'withdraw'));
  await assert.rejects(f.apply(f.make(1,'switch',9)));
});

test('withdraw before activation closes the matching intake and forbids a later switch',async()=>{
  const {changeIntake}=await import('./stage-host.mts');
  const f=fixture();
  await f.apply(f.make(1,'install-off'));
  const selection=f.make(1,'switch',7);
  const command={action:'open-submissions',decision:selection.decision,candidate:selection.witness.candidate,
    policy:selection.witness.policy,build:hash('compiled'),once:'a'.repeat(24),expires:Date.now()+60000};
  const host=f.host(command);
  host.plan=f.host(selection).plan;
  await changeIntake(host,command);
  assert.ok(f.state.intake);
  const withdraw=f.make(1,'withdraw');
  await f.apply(withdraw);
  assert.equal(f.state.intake,null);
  assert.equal(f.state.closed[0].generation,7);
  assert.equal(f.state.stamp.active,null);
  await assert.rejects(f.apply(selection));
  await assert.rejects(f.apply(f.make(1,'switch',8)));
});
