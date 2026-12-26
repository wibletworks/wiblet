import {layoutLocks} from '../../apps/bridge/src/layout-locks.ts';
// Scripted SQL responses. The actual visitors, package inspector, provider registry,
// Forms admission and receipt writer run unmodified. No database or transport.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { visits } from '../../apps/bridge/src/visits.ts';
import { forms111 } from '../../apps/bridge/src/forms-receipt.ts';
import { validatePlugins } from '../../internal/plugin/validate.mts';
import { reviewedForms } from '../forms-notices/inputs.mjs';
import { capture } from '../forms-notices/recorder.mjs';
import { exerciseIn } from './transaction.mjs';

const forms=reviewedForms(), provider={...validatePlugins([capture])[0],contract:1};
assert.deepEqual(forms111,forms.identity);
const rows=(...rows)=>({rows,rowCount:rows.length});
function fixture() {
  const scope={installation:randomUUID(),site:'example',source:{stage:'test',name:randomUUID(),epoch:2}};
  const profile='a'.repeat(64), release=randomUUID(), controller=new AbortController();
  const policy={external:true,generation:8,profile,pins:{consumer:forms111,provider}};
  const state={enabled:true,ready:true,current:true,wall:1200,stage:structuredClone(forms.files),
    provider:structuredClone(capture),controller,policy,count:0,hook:()=>{},change:()=>{}};
  let durable={attempts:new Map(),receipts:[],entries:[],decisions:new Map(),jobs:[],evidence:[]};
  async function inTurn(work) {
    const tx=structuredClone(durable);
    // Keep Buffer seals for the visitor's real replay comparison.
    for(const row of tx.attempts.values()) row.seal=Buffer.from(row.seal);
    const db={async query(sql,args){
      state.hook(sql);
      const [a,b,c,d,e,,receipt]=args;
      if(sql.startsWith('SELECT receipt, at, seal')){
        const row=tx.attempts.get(a+b); return row?rows(row):rows();
      }
      if(sql.startsWith('SELECT count(*)')) return rows({count:state.count});
      if(sql.startsWith('INSERT INTO live.attempts')){
        tx.attempts.set(a+b,{receipt:c,at:new Date(1000),seal:d,sealed_by:e,rush:receipt});
        return rows({at:new Date(1000)});
      }
      if(sql.includes('plugin_control.hold_receipt'))sql=layoutLocks('p_test_'+'a'.repeat(40));
      if(sql.includes('SELECT p.generation AS registry')){
        assert.deepEqual(args.slice(0,5),[4,scope.installation,scope.site,scope.source.name,2]);
        assert.equal(tx.attempts.get(receipt+args[7]).receipt,args[5]);
        assert.match(sql,/a.xmin=pg_current_xact_id/);
        assert.match(sql,/FOR SHARE OF a,y,p,b,l/);
        return state.stale?rows():rows({registry:policy.generation});
      }
      if(sql.startsWith('SELECT p.generation,')) return rows(policy);
      if(sql.startsWith('SELECT rush')) return rows({rush:false});
      if(sql.startsWith('SELECT number')) return rows({number:4});
      if(sql.startsWith('SELECT restored_from')) return rows({restored_from:null});
      if(sql==='scripted restricted insertion'){
        tx.entries.push(args); return rows({entry:String(tx.entries.length)});
      }
      if(sql.startsWith('INSERT INTO job_trial.jobs')){tx.jobs.push(args);return rows({});}
      if(sql.startsWith('INSERT INTO notice_trial.decisions')){
        tx.decisions.set(a,{status:b,job:c,decision:d}); return rows({});
      }
      if(sql.startsWith('INSERT INTO notice_trial.evidence')){
        tx.evidence.push(args); return rows({job:b});
      }
      if(sql.startsWith('SELECT status,job')) return rows(tx.decisions.get(a));
      if(sql.startsWith('INSERT INTO notice_trial.forms_received')){
        assert.match(sql,/e.xmin=d.xmin/);
        assert.equal(args[9],forms111.digest);
        assert.equal(args[12],policy.generation);
        assert.equal(args[14],String(tx.entries.length));
        assert.equal(args[16],tx.decisions.get(a).status);
        tx.receipts.push(args); return rows({receipt:a});
      }
      if(sql.startsWith('SELECT r.form,r.status')){
        const saved=tx.receipts.find(x=>x[0]===a), marker=tx.decisions.get(a);
        const job=tx.jobs.some(([key])=>key===marker.job);
        return rows({form:saved[15],status:marker.status,state:job?'waiting':marker.status,
          evidence:tx.evidence.some(([id])=>id===a),job});
      }
      assert.fail(sql);
    }};
    const result=await work(db);
    durable=tx;
    return result;
  }
  const act={check:()=>({fine:true}),async run(db,a,taken){
    const {form,digest,fields}=a;
    const booking={owner:'owner',release,policy:4,epoch:5,form,digest,revision:7,
      generation:8,routeGeneration:6,route:(form==='question'?'b':'c').repeat(64),expires:9000};
    const target={site:scope.site,stage:'test',actor:'owner',human:'owner',grant:null,issuer:null,booking};
    const notification={target,value:async()=>{},authorize:async(_,held,actual)=>({
      target:held,scope:actual,withdrawn:controller.signal,current:async()=>state.current,
      ready:state.ready,profile,consumer:{pin:forms111,management:forms.files,stage:state.stage},
      provider:{pin:provider,management:capture,stage:state.provider}
    })};
    const lease={scope,release,activation:9,policy:4,revision:7,form,digest,expires:10000,
      notification:state.enabled?notification:null,withdrawn:controller.signal,current:()=>state.current,
      clock:()=>state.wall,reopenIn:async client=>{
        assert.equal(client,db);return {management:forms.files,stage:state.stage};
      }};
    const cells={form,state:state.spam?'spam':'new',from:fields.from,message:fields.message};
    if(form==='enquiry') Object.assign(cells,{name:fields.name,more:[{id:'day',question:'Which day?',value:fields.day}]});
    lease.insertIn=async client=>{
      assert.equal(client,db);
      const row=await client.query('scripted restricted insertion',
        [form,cells.name??null,cells.from,cells.message,JSON.stringify(cells.more??[]),cells.state]);
      return {ref:randomUUID(),number:row.rows[0].entry};
    };
    state.change(lease,cells);
    await exerciseIn(db,a,taken,{kind:'add',target:'enquiry',cells},lease);
  }};
  const visitors=visits({secret:randomUUID(),acts:{'forms.send':act},inTurn,
    policyIn:async()=>({seconds:60,age:()=>0,open:{question:{to:'forms.send'},enquiry:{to:'forms.send'}}})});
  function attempt(form='question'){
    return {form,key:randomUUID(),digest:forms.forms.find(f=>f.id===form).digest,from:null,
      fields:{from:'test@example.invalid',message:'Synthetic question',
        ...(form==='enquiry'?{name:'Example',day:'2027-01-02'}:{})}};
  }
  return {state,attempt,take:visitors.take,read:()=>durable};
}

test('same visitor transaction, distinct shapes, stable retry and conflict, no visitor data in notifications',async()=>{
  const {take,attempt,read}=fixture(), a=attempt(), b=attempt('enquiry');
  const first=await take(a),second=await take(b);
  assert.equal(first.is,'received');assert.notEqual(first.receipt,second.receipt);
  assert.deepEqual(await take(a),first);
  assert.equal((await take({...a,fields:{...a.fields,message:'changed'}})).is,'other');
  const {receipts,entries,evidence,jobs}=read();
  assert.deepEqual(receipts.map(r=>r[16]),['queued','queued']);
  assert.equal(entries[0][1],null);
  assert.equal(JSON.parse(entries[1][4])[0].value,b.fields.day);
  assert.equal(evidence.length,2);assert.equal(jobs.length,2);
  assert.notEqual(jobs[0][2],jobs[1][2]);
  assert.doesNotMatch(JSON.stringify([receipts,evidence,jobs]),/Synthetic question|test@example|2027-01-02/);
});

for(const [label,change,outcome] of [
  ['form off',s=>s.enabled=false,'off'],['stage off',s=>s.policy.external=false,'off'],
  ['rush',s=>s.count=60,'off'],['trap',s=>s.spam=true,'off'],
  ['missing settings',s=>s.ready=false,'unavailable'],
  ['stale registry',s=>s.policy.generation++,'unavailable'],
  ['changed provider',s=>s.provider.delete('plugin.json'),'unavailable']
]) test(label+' saves only the original decision, never backfills',async()=>{
  const {take,attempt,read,state}=fixture(),a=attempt();
  change(state);
  const saved=await take(a);
  assert.equal(saved.is,'received');
  state.enabled=state.ready=state.policy.external=true;
  state.policy.generation=8;state.count=0;state.spam=false;state.provider=capture;
  assert.deepEqual(await take(a),saved);
  assert.equal(read().entries.length,1);assert.equal(read().decisions.get(saved.receipt).status,outcome);
  assert.equal(read().jobs.length+read().evidence.length,0);
});

for(const [label,change] of [
  ['restored pairing or no winning lock',s=>s.stale=true],
  ['clock before receipt',s=>s.wall=999],
  ['missing explicit form setting',s=>s.change=l=>delete l.notification],
  ['wrong stage',s=>s.change=l=>l.scope.source.stage='production'],
  ['old package',s=>s.stage.delete('guides/build.md')],
  ['wrong definition',s=>s.change=l=>l.digest='1'.repeat(64)],
  ['approval for a different form',s=>s.change=l=>l.notification.target.booking.form='enquiry'],
  ['injected note',s=>s.change=(_,c)=>c.note='not permitted'],
  ['revocation at reservation',s=>s.hook=sql=>{if(sql.includes('INSERT INTO notice_trial.evidence'))s.controller.abort();}],
  ['failure after booking',s=>s.hook=sql=>{if(sql.startsWith('INSERT INTO notice_trial.forms_received'))throw Error('rollback');}],
  ['expiry on final insert',s=>s.hook=sql=>{if(sql.startsWith('INSERT INTO notice_trial.forms_received'))s.wall=10000;}],
  ['authority lost on final insert',s=>s.hook=sql=>{if(sql.startsWith('INSERT INTO notice_trial.forms_received'))s.current=false;}]
]) test(label+' rolls back attempt and all entry, receipt and queue writes',async()=>{
  const {take,attempt,read,state}=fixture();
  change(state);
  await assert.rejects(take(attempt()));
  for(const collection of Object.values(read()))assert.equal(collection.size??collection.length,0);
});
