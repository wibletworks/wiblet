import assert from 'node:assert/strict';
import test from 'node:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { newOnce, newPair, signed } from '../../../internal/bridge/link.ts';
import { validatePlugins } from '../../../internal/plugin/validate.mts';
import { form, email, long, line, date } from '../../../internal/publishing/form.ts';
import { sha256 } from '../../../internal/publishing/delivery.ts';
import { visitorBuild, installedVisitor } from '../src/installed-visitor.ts';
import { visits } from '../src/visits.ts';

function fixture() {
  const root=join(import.meta.dirname,'../../../plugins/forms-1.1.1');
  const files=new Map(readdirSync(root,{recursive:true}).filter(p=>statSync(join(root,p)).isFile())
    .map(p=>[p,readFileSync(join(root,p))]));
  const [{id,publisher,version,digest}]=validatePlugins([files]);
  const pin={id,publisher,version,digest};
  const admin=newPair(), bridge=newPair(), once=newOnce();
  const pair={owner:'synthetic',stage:'test',epoch:2,admin:admin.public,bridge:bridge.public};
  const ask=JSON.stringify({format:1,stage:'test',epoch:2,moment:'first',once,call:'plugins.installOff',
    given:{stage:'test',action:'install-off',owner:pair.owner,pin,files:[...files].map(([p,v])=>[p,v.toString('base64')])}});
  const answer=JSON.stringify({format:1,once,moment:'second',value:{...pin,state:'off'}});
  const exchange={ask:{text:ask,signature:signed(admin,'ask',ask)},answer:{text:answer,signature:signed(bridge,'answer',answer)}};
  const declare=(id,fields)=>form(id,{to:'forms.send',fields,
    privacy:files.get('site/'+id+'.ts.example').toString().match(/^const privacy = '([^']+)'$/m)[1]});
  const project={compiler:'1.0.0',draw:sha256('draw'),declarations:[
    declare('enquiry',{name:line('Your name'),from:email('Email'),message:long('Message'),day:date('Which day?')}),
    declare('question',{from:email('Where can we reply?'),message:long('What would you like to know?')})]};
  const build=visitorBuild(pair,exchange,files,new Map(files),project);
  const binding={...pair,once,site:'sample',database:'test-fixture',candidate:'sha256:'+sha256('page'),
    generation:3,policy:8,build:build.snapshot.digest};
  return {binding,project,build,exchange,management:new Map(files),stage:new Map(files)};
}

test('real package, generated actions, matching signed exchange and both retained copies',()=>{
  const f=fixture();
  assert.equal(f.binding.build,'5d081d41e474641b587d91b055ffd97e32db48d7f1183b87fb68cb2d5b1789fb');
  for(const [i,id] of ['enquiry','question'].entries()) {
    assert.ok(f.build.html[i].startsWith('<form method="post" action="/-/forms/'+id+'/'+f.build.snapshot.forms[i].digest+'">'));
  }
  for(const change of [
    x=>x.binding.stage='production',x=>x.binding.epoch++,x=>x.binding.owner='other',
    x=>x.exchange.answer.text+=' ',x=>x.exchange.ask.signature='x'.repeat(86),
    x=>x.management.delete('guides/use.md'),x=>x.stage.delete('plugin.json')]) {
    const x=fixture(); change(x);
    assert.throws(()=>visitorBuild(x.binding,x.exchange,x.management,x.stage,x.project));
  }
});

function exercise(f) {
  let saved, pending;
  const writes=[];
  const db={async query(sql,values) {
    if(sql.startsWith('SELECT receipt'))return {rows:saved?.key===values[1]?[saved]:[]};
    if(sql.startsWith('SELECT count'))return {rows:[{count:0}]};
    if(sql.startsWith('INSERT INTO live.attempts')) {
      const [,,receipt,seal,sealed_by]=values;
      pending={key:values[1],at:new Date(),receipt,seal,sealed_by};
      return {rows:[pending]};
    }
    assert.match(sql,/pg_catalog.pg_trigger/);
    return {rowCount:f.missing?1:2};
  }};
  const acts=installedVisitor(f.binding,f.project,{
    async hold(client){assert.equal(client,db);return f;},
    async write(client,a,t){
      assert.equal(client,db);assert.equal(t.receipt,pending.receipt);
      if(f.refused)throw Error('trigger refused');
      writes.push(a.form);
    }
  });
  const {take}=visits({acts,secret:'synthetic-only',async inTurn(run){
    pending=null;const result=await run(db);if(pending)saved=pending;return result;
  },async policyIn(){return {open:{question:{to:'forms.send'}},age:()=>0,seconds:60};}});
  const input={form:'question',digest:f.build.snapshot.forms[1].digest,key:newOnce(),from:null,
    fields:{from:'guest@example.invalid',message:'Example'}};
  return {input,take,writes};
}

test('ordinary visits keeps winning transaction and resolves retry before a later withdrawal',async()=>{
  const f=fixture(),{input,take,writes}=exercise(f);
  const answer=await take(input);
  assert.equal(answer.is,'received');
  f.binding.policy++;
  assert.deepEqual(await take(input),answer);
  assert.equal((await take({...input,fields:{...input.fields,message:'Changed'}})).is,'other');
  await assert.rejects(take({...input,key:newOnce()}));
  assert.deepEqual(writes,['question']);
});

test('missing queue, stale release, mismatched form and failed insert cannot confirm',async()=>{
  for(const change of [f=>f.missing=true,f=>f.refused=true,f=>f.binding.generation++,f=>f.binding.once=newOnce(),
    (f,a)=>a.digest=f.build.snapshot.forms[0].digest]){
    const f=fixture(),{input,take,writes}=exercise(f);
    change(f,input);
    await assert.rejects(take(input));
    assert.deepEqual(writes,[]);
  }
});

test('Test Live shares one restricted row, reference and confirmed receipt across both forms', async()=>{
  const {testIntake}=await import('../src/installed-visitor.ts');
  const {createHmac,randomBytes,randomUUID}=await import('node:crypto');
  const {reviewedForms}=await import('../../../tools/forms-notices/inputs.mjs');
  const {forms,files,pin}=reviewedForms();
  const f=fixture(),installation=randomUUID(),database=randomUUID();
  Object.assign(f.binding,{installation,database});
  const {site,stage,epoch,generation,policy,candidate}=f.binding;
  const secret=randomBytes(32),layout=sha256('layout');
  const schema=sha256(JSON.stringify(JSON.parse(files.get('plugin.json')).tables));
  const destination={site,stage,pin,database,schema,layout,generation,candidate};
  const mac=(...data)=>createHmac('sha256',secret).update(JSON.stringify(data)).digest('hex');
  const binding=mac('storage',site,stage,database,pin.publisher,pin.id,pin.version,pin.digest,schema,forms);
  let admitted=true, writes=0,ref,checked=0,closing=false;
  const {example}=await import('../../../tools/provider-stage/fixture.mjs');
  const provider=example(true);
  Object.assign(provider.scope,{site,installation,source:{stage,name:database,epoch}});
  Object.assign(provider.target,{site,human:f.binding.owner});
  Object.assign(provider.booking,{owner:f.binding.owner,release:candidate,revision:1,policy,generation:8});
  const {forms111}=await import('../src/forms-receipt.ts');
  const policyRow={generation:8,external:true,profile:'b'.repeat(64),pins:{consumer:forms111,provider:provider.provider}};
  let notification=null,marker,job,expected='off',missing=false,confirmed=0;
  const db={async query(sql,args){
    const row=x=>({rowCount:1,rows:[x]});
    if(sql.includes('pg_catalog.pg_trigger'))return {rowCount:2};
    if(sql.startsWith('SELECT form_receipts.hold'))return row({admitted});
    if(sql.includes('pg_catalog.pg_roles'))return row({writer:'17'});
    if(sql.includes('plugin_control.hold_release'))return row({now_ms:1200,high_water:900});
    if(sql.includes('plugin_control.hold_receipt')||sql.startsWith('SELECT p.generation AS registry'))return row({registry:8});
    if(sql.startsWith('SELECT p.generation,'))return row(policyRow);
    if(sql.startsWith('SELECT rush'))return row({rush:false});
    if(sql.startsWith('SELECT number FROM live.policy'))return row({number:policy});
    if(sql.startsWith('SELECT restored_from'))return row({restored_from:null});
    if(sql.startsWith('INSERT INTO job_trial.jobs')){job=args[0];return row({});}
    if(sql.startsWith('INSERT INTO notice_trial.decisions')){
      marker={status:args[1],job:args[2]};return row({});
    }
    if(sql.startsWith('INSERT INTO notice_trial.evidence')){assert.equal(args[1],job);return row({job});}
    if(sql.startsWith('SELECT status,job'))return row(marker);
    if(sql.startsWith('SELECT f.job,f.registry_generation')){
      assert.equal(args[1],ref);
      return missing ? {rows:[]} : row({job:marker.job,registry_generation:8});
    }
    if(sql.startsWith('SELECT 1 AS ready')){assert.equal(args[1],job);confirmed++;return row({});}
    if(sql.startsWith('SELECT count'))return row({total:0});
    if(sql.startsWith('SELECT number'))return {rows:[]};
    if(sql.startsWith('INSERT INTO plugin_ops.records')){
      ref=args[3]; assert.match(args[7],/^[0-9a-f]{64}$/); return row({});
    }
    if(sql.startsWith('INSERT INTO notice_trial.forms_received')){
      assert.match(sql,/JOIN plugin_ops.records/);
      assert.equal(args[1],ref);assert.equal(args[14],'1');return row({receipt:args[0]});
    }
    if(sql.startsWith('INSERT INTO plugin_ops.journal')){
      assert.equal(args[9],ref);assert.equal(args[11],expected);checked++;
      assert.deepEqual(args.slice(12),expected==='queued'?[job,8]:[null,null]);
      if(closing)admitted=false;
      return row({});
    }
    if(sql.startsWith('SELECT 1 AS linked')){assert.equal(args[9],ref);return row({});}
    assert.match(sql,/^(SELECT receipt FROM live.attempts|INSERT INTO plugin_ops.attempts|INSERT INTO notice_trial.decisions|SELECT 1 WHERE plugin_control.advance_clock)/);
    return row({});
  }};
  const act=testIntake({binding:f.binding,project:f.project,hold:async()=>f,
    noticeIn:async c=>{assert.equal(c,db);return notification;},
    connect:async()=>assert.fail(),async authorize(client,attempt){
      assert.equal(client,db);
      const {digest,form,key}=attempt;
      const operation='forms.send';
      const authority=mac('grant',binding,generation,candidate,layout,operation,['visitor',digest]);
      return { operation:[destination,secret,[files],forms],
        review:async()=>({...destination,enabled:true,operation,kind:'visitor',key,digest,trapped:false,issued:1000}),
        grant:{login:'login_'+'a'.repeat(44),epoch,approved:{kind:'add',attempt},fence:async c=>assert.equal(c,db),
          rows:async(c,p)=>{assert.equal(c,db);assert.equal(p.cells.form,form);writes++;return [{_number:'1'}];},
          grant:{...destination,plugin:'forms',operation,digest:pin.digest,authority,metadata:{binding,policy},
            columns:['form','state',...Object.keys(attempt.fields).map(k=>k==='day'?'more':k)],numbers:[]}},
        receipt:{scope:{installation,site,source:{name:database,stage,epoch}},release:candidate,
          activation:generation,policy,revision:1,form,digest,expires:2000,
          reopenIn:async()=>({management:files,stage:files}),current:()=>true,clock:()=>1200,
          withdrawn:new AbortController().signal,notification:null} };
    }})['forms.send'];
  for(const {id:form,digest} of forms){
    const fields={from:'visitor@example.org',message:'Hello',...(form==='enquiry'?{name:'Example',day:'2027-01-04'}:{})};
    const run=()=>act.run(db,{form,digest,fields,from:null,key:newOnce()},
      {receipt:randomUUID(),at:new Date(1000).toISOString(),rush:false,form});
    admitted=false;
    await assert.rejects(run(),/Test form unavailable/);
    admitted=true;
    await run();
    closing=true;
    await assert.rejects(run(),/Test form unavailable/);
    closing=false;
    if(form==='question'){
      admitted=true;
      const {value,target,authorize}=provider;
      notification={value,target,authorize};
      target.booking.owner='different';
      await assert.rejects(run(),/Test form unavailable/);
      target.booking.owner=f.binding.owner;
      expected='queued';
      missing=true;
      await assert.rejects(run(),/Missing transaction-local notice/);
      missing=false;
      await run();
      provider.state.ready=false;
      expected='unavailable';
      await run();
      notification=null;
      expected='off';
    }
  }
  assert.equal(writes,7);
  assert.equal(checked,6);
  assert.equal(confirmed,1);
});
