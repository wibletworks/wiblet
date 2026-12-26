import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { placementNoticeWorker } from '../../internal/plugin/form-notice-worker.mts';
import { schedule, tick, advance } from '../../apps/bridge/src/jobs.ts';
import { example } from './fixture.mjs';

function rehearsal(useResend=false) {
  const policy={generation:1,external:false,profile:null,pins:null};
  const markers=new Map(), audit=[];
  let proof,restored=false;
  const rows=(...rows)=>({rows,rowCount:rows.length});
  const db={async query(sql,args) {
    if(sql.startsWith('SELECT p.generation AS registry')) return rows({registry:policy.generation});
    if(sql.startsWith('INSERT INTO notice_trial.forms_received')) return rows({receipt:args[0]});
    if(sql.startsWith('SELECT f.job,f.registry_generation')) return rows({job:markers.get(args[0]).job,registry_generation:policy.generation});
    if(sql.startsWith('SELECT p.generation,p.external')) return restored?rows():rows({...policy});
    if(sql.startsWith('UPDATE notice_trial.policy')) {
      if(policy.generation!==args[0]) return rows();
      Object.assign(policy,{external:args[1],profile:args[2],pins:JSON.parse(args[3])});
      return rows({generation:++policy.generation});
    }
    if(sql.startsWith('INSERT INTO notice_trial.audit')) { audit.push(args);return rows({ordinal:audit.length}); }
    if(sql.startsWith('SELECT rush')) return markers.has(args[0])?rows():rows({rush:false});
    if(sql.startsWith('SELECT number')) return rows({number:4});
    if(sql.startsWith('SELECT p.generation,')) return rows(policy);
    if(sql.startsWith('SELECT restored_from')) return rows({restored_from:null});
    if(sql.startsWith('INSERT INTO job_trial.jobs')) return rows({});
    if(sql.startsWith('INSERT INTO notice_trial.decisions')) {
      markers.set(args[0],{status:args[1],job:args[2],decision:args[3]});return rows({});
    }
    if(sql.startsWith('INSERT INTO notice_trial.evidence')) {
      proof={receipt:args[0],key:args[1],...JSON.parse(args[2])}; return rows({job:proof.key});
    }
    if(sql.startsWith('SELECT status,job')) return rows(markers.get(args[0]));
    if(sql.startsWith('SELECT d.decision')) return proof?.key===args[0] &&
      JSON.stringify({actor:proof.actor,human:proof.human,grant:proof.grant,issuer:proof.issuer,booking:proof.booking})===args[3]?rows({...proof,proof}):rows();
    assert.fail(sql);
  }};
  const fixture=example(useResend);
  async function select() {
    const initial=await fixture.operation(db,'status');
    const setup=await fixture.operation(db,'configure',initial.revision);
    const selected=await fixture.operation(db,'select',setup.revision);
    return {initial,selected};
  }
  return {...fixture,db,select,audit,markers,restore(){restored=true;}};
}

test('shared settings hold, one winning receipt and withdrawal without a credential',async()=>{
  const {db,select,operation,admit,pending,state,audit,markers,restore}=rehearsal();
  const first=randomUUID();
  assert.equal((await admit(db,first)).status,'off');
  const {initial,selected}=await select();
  assert.equal(selected.delivery,'off');
  await assert.rejects(operation(db,'withdraw',initial.revision));
  await assert.rejects(admit(db,first));
  const {status,key}=await admit(db,randomUUID());
  assert.equal(status,'queued');
  assert.equal((await pending(db,key)).receipt.decision.generation,3);
  assert.equal(markers.size,2);
  state.ready=false;
  await operation(db,'withdraw',selected.revision);
  assert.equal(await pending(db,key),undefined);
  assert.deepEqual(audit.map(x=>x.slice(2)),[['status',1,1],['configure',1,2],['select',2,3],['withdraw',3,4]]);
  restore();
  await assert.rejects(operation(db,'status'));
});

test('changed retained bytes and stale authority cannot book',async()=>{
  const {db,select,admit,state,markers}=rehearsal();
  await select();
  state.valid=false;
  await assert.rejects(admit(db,randomUUID()),/Forms receipt refused/);
  state.valid=true;
  state.stage.set('guides/use.md',Buffer.from('changed'));
  assert.equal((await admit(db,randomUUID())).status,'unavailable');
  assert.equal(markers.size,1);
});

test('withdrawal during reservation rejects the outer transaction',async()=>{
  const {db,select,admit,state}=rehearsal();
  await select();
  await assert.rejects(admit(db,randomUUID(),()=>state.controller.abort()),/unavailable|refused/);
});

test('a new actor, replaced issuer, changed route or restored stage cannot reuse a receipt',async()=>{
  const {db,select,admit,pending,restore,booking}=rehearsal();
  await select();
  const {key}=await admit(db,randomUUID());
  for(const patch of [{actor:'other'},{issuer:'new'},{grant:'other'},{booking:{...booking,routeGeneration:9}},
    {booking:{...booking,generation:10}},{booking:{...booking,digest:'e'.repeat(64)}}])
    assert.equal(await pending(db,key,patch),undefined);
  restore();
  await assert.rejects(pending(db,key));
});

for (const withdraw of [false,true]) test(withdraw?'withdrawal after recordSend holds for reconciliation':
  'two recorder workers share one conditional reservation',async()=>{
  const {scope,db,select,admit,pending,state,value}=rehearsal();
  await select();
  const {key}=await admit(db,randomUUID());
  const {receipt}=await pending(db,key);
  const now={wall:Date.now(),up:1000,boot:'fixture'};
  const [claim]=tick(scope.source,[schedule(scope.source,key,'external',now.wall)],now);
  let stored=claim;
  const create=()=>placementNoticeWorker({
    host:{transact:run=>run(value)},authority:{hold:()=>()=>!state.controller.signal.aborted},clock:()=>now,
    review:async(tx,id)=>{assert.equal(tx,value);return pending(db,id);},
    async store(source,cmd) {
      const next=advance(stored,{...source,key,revision:cmd.revision},cmd.action,now);
      if (!next) return null;
      stored=next;
      if (withdraw && next.state==='sending') state.controller.abort();
      return next;
    }
  });
  const a=create(),b=create();
  if (withdraw) {
    assert.equal(await a.run(receipt,claim),'unknown');
    assert.equal(stored.state,'unknown');
    assert.equal(await b.run(receipt,claim),'held');
    assert.deepEqual(a.captures(),[]);
  } else {
    assert.deepEqual((await Promise.all([a.run(receipt,claim),b.run(receipt,claim)])).sort(),['recorded','stale']);
    assert.deepEqual([...a.captures(),...b.captures()],[key]);
    assert.equal(stored.state,'done');
  }
});

import { resendTestCapture } from '../../internal/plugin/resend-test-capture.mts';
import { providerRecorder } from '../../internal/plugin/provider-journal.mts';
import { providerSummary, providerSummaryOperation, summaryResource } from '../../apps/server/src/provider-summary.ts';
import { composeOperations } from '../../apps/server/src/mcp/dispatch.ts';
import { resourceInventory } from '../../internal/operations/registration.mts';

for (const scenario of ['duplicate','resend package','resend timeout','resend withdrawn','closed intake','withdraw','expired','reboot','lost acknowledgement','late','replaced actor']) {
  test('journal transaction boundary — '+scenario,async()=>{
    const {scope,db,select,admit,state,value,authorize,target,provider}=rehearsal(scenario.startsWith('resend'));
    const success=['duplicate','resend package'].includes(scenario);
    if(scenario==='resend package') assert.equal(provider.id,'resend');
    await select();
    const {key}=await admit(db,randomUUID());
    const now={wall:Date.now(),up:1000,boot:'fixture'};
    const [claim]=tick(scope.source,[schedule(scope.source,key,'external',now.wall)],now);
    const row={...now,published:now.wall,uptime:now.up,startup:now.boot,fresh:60,tries:1,state:'claimed',revision:2};
    const steps=[],intents=[],admissions=[];
    const client={async query(sql,args) {
      if(sql.startsWith('SELECT 1 FROM notice_trial.forms_received')) return {rows:scenario==='closed intake' && steps.length?[]:[{}]};
      if(sql.startsWith('SELECT j.revision')) return {rows:args[1]===row.revision?[{...row}]:[]};
      if(sql.startsWith('INSERT INTO notice_trial.admissions')) {
        admissions.push(args);return {rows:[{job:key}]};
      }
      if(sql.startsWith('UPDATE job_trial.jobs')) {
        assert.equal(args[1],row.revision);
        assert.equal(args[3],row.state);
        steps.push(row.state=args[2]);
        return {rows:[{revision:++row.revision}]};
      }
      if(sql.startsWith('INSERT INTO job_trial.intents')) {
        intents.push(args);return {rows:[{key}]};
      }
      return db.query(sql,args);
    }};
    const {capture,requests}=resendTestCapture(scope.site,3,target.booking.route,
      scenario==='resend package'?[{status:200,body:{id:randomUUID()}}]:[]);
    const host={capture,transport:'test-recorder',clock:()=>now,async transact(id,run) {
      assert.equal(key,id);
      const result=await run({db:client,authorize,target,value,current:async()=>state.valid});
      if(result?.state==='sending') {
        if(scenario==='withdraw'||scenario==='resend withdrawn') state.controller.abort();
        if(scenario==='expired') now.up+=30000;
        if(scenario==='reboot') now.boot='next';
        if(scenario==='lost acknowledgement') throw Error('lost commit');
        if(scenario==='late') { row.revision++;row.state='unknown'; }
        if(scenario==='replaced actor') target.actor='replacement';
      }
      return result;
    }};
    assert.equal(await providerRecorder(scope,{...host,transport:undefined})(claim),'held');
    if(scenario.startsWith('resend'))
      assert.equal(await providerRecorder(scope,{...host,capture:undefined})(claim),'held');
    const run=providerRecorder(scope,host);
    assert.equal(await run({...claim,stage:'production'}),'held');
    assert.equal(await run({...claim,name:randomUUID()}),'held');
    assert.equal(await run({...claim,revision:1}),'held');
    assert.equal(await run(claim),success?'recorded':'unknown');
    assert.equal(await providerRecorder(scope,host)(claim),'held');
    assert.equal(requests().length,['resend package','resend timeout'].includes(scenario)?1:0);
    if(requests().length)assert.equal(requests()[0].headers['Idempotency-Key'],'wiblet/test/'+key);
    assert.deepEqual(admissions,success?[[key,3,'sending'],[key,4,'done']]:[[key,3,'sending']]);
    assert.deepEqual(intents,[[key,3,scope.source.epoch,4]]);
    assert.deepEqual(steps,success?['sending','done']:
      ['late','lost acknowledgement'].includes(scenario)?['sending']:['sending','unknown']);
  });
}

test('reviewed summary is shared, scoped, read-only and redacted at listing and call',async()=>{
  const {scope}=example();
  const providerDigest='b'.repeat(64);
  const resource=summaryResource(scope,providerDigest);
  let valid=true,withdraw=false;
  const tx={scope,providerDigest,current:async r=>valid && r===resource,db:{async query(sql,args) {
    assert.match(sql,/ORDER BY revision DESC LIMIT 1/);
    assert.deepEqual(args,[scope.installation,scope.site,scope.source.name,3,providerDigest,'submission.notice']);
    if(withdraw) valid=false;
    return {rows:[{state:'done',total:'3',private:'hidden'},{state:'unknown',total:'1'}]};
  }}};
  const principal={installation:scope.installation,workspace:'w',site:scope.site,stage:'test',agent:'agent',
    sponsor:'owner',grant:'g',client:'client'};
  const module=providerSummaryOperation({hold:async(_,descriptor,target,use)=>use({
    ...principal,transaction:tx,scope:held,saved,now:()=>1,allowed:async()=>true
  })});
  const d=module.descriptor;
  const held={...principal,destination:scope.source.name,resource,restrictions:'a'.repeat(64),
    source:{kind:'core',revision:d.revision}};
  const saved=resourceInventory([{...d,kind:'read'}]).review(held,'granular',[d],null);
  assert.ok(saved);
  const bind=composeOperations([module],[]), api=bind(principal);
  assert.equal((await api.list())[0].annotations.readOnlyHint,true);
  const result=await providerSummary(tx);
  assert.deepEqual(result.counts,{off:0,unavailable:0,waiting:0,claimed:0,sending:0,recorded:3,unknown:1,stopped:0});
  assert.ok(!JSON.stringify(result).includes('hidden'));
  assert.deepEqual(await api.call(d.name,{}),{status:'ok',output:result});
  assert.deepEqual(await api.call(d.name,{stage:'production'}),{status:'invalid'});
  assert.deepEqual(await bind({...principal,stage:'production'}).list(),[]);
  tx.providerDigest=null;
  assert.deepEqual(await api.list(),[]);
  tx.providerDigest=providerDigest;
  withdraw=true;
  assert.deepEqual(await api.call(d.name,{}),{status:'unavailable'});
  assert.deepEqual(await api.list(),[]);
  assert.deepEqual(await api.call(d.name,{}),{status:'denied'});
});

test('unassigned counts cannot inherit a selected provider, missing or invalid history fails closed',async()=>{
  const {scope}=example();
  let rows=[{state:'off',total:'2'},{state:'unavailable',total:'1'}];
  const tx={scope,providerDigest:null,current:async()=>true,db:{query:async()=>({rows})}};
  assert.equal((await providerSummary(tx)).counts.off,2);
  for(rows of [[],[{state:null,total:'1'}],[{state:'done',total:'2'}],[{state:'off',total:'9007199254740992'}]])
    await assert.rejects(providerSummary(tx));
  rows=[{state:null,total:'0'}];
  assert.equal((await providerSummary(tx)).counts.off,0);
  scope.source.stage='production';
  await assert.rejects(providerSummary(tx));
});

import {bindOperation} from '../../apps/bridge/src/plugin-operation-scope.ts';
import {noticeLinkIn} from '../../internal/plugin/provider-journal.mts';
import {forms111} from '../../apps/bridge/src/forms-receipt.ts';

test('current operation confirmation requires this transaction’s Forms journal, evidence and waiting job',async()=>{
  const {scope,booking,admit,select,db}=rehearsal(true);
  await select();
  const saved=await admit(db,randomUUID());
  assert.equal(saved.noticeGeneration,3);
  const {form,digest,release}=booking;
  const grant={site:scope.site,stage:'test',database:scope.source.name,plugin:'forms',generation:9,candidate:release,
    operation:'forms.send',authority:'visitor',layout:'layout',numbers:[],metadata:{binding:'binding',policy:4}};
  const bound=bindOperation({login:'login_'+'a'.repeat(44),grant,epoch:scope.source.epoch,
    approved:{kind:'add',attempt:{form,digest,key:randomUUID()}}},'binding','layout');
  let visible=true;
  const client={async query(sql,args){
    if(sql.startsWith('SELECT 1 AS linked')) return {rowCount:1};
    assert.match(sql,/JOIN notice_trial.forms_received/);
    assert.match(sql,/JOIN notice_trial.evidence/);
    assert.match(sql,/h.xmin=n.xmin/);
    assert.doesNotMatch(sql,/dispatch_trial|provider_trial/);
    assert.deepEqual(args,[saved.receipt,saved.job,scope.site,'test',scope.source.name,3,forms111,4,form,digest]);
    return {rowCount:Number(visible)};
  }};
  const confirm=()=>bound.confirm(client,saved.receipt,saved.ref,saved.status,saved.job,forms111);
  await confirm();
  visible=false;
  await assert.rejects(confirm);
  await assert.rejects(noticeLinkIn({query:async()=>({rows:[]})},saved));
  await assert.rejects(noticeLinkIn({query:async()=>({rows:[{job:saved.job,registry_generation:3}]})},{...saved,status:'off'}));
});
