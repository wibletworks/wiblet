import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { formsPin, type ReviewV1, type RecordSourceV1 } from './record-view-v1.mts';
import { ledgerRequest, seedLedger, type OwnerReview } from './record-ledger-v1.mts';
import { policyDigest, freezeReceipt, type Policy, type Release } from './record-ledger-policy.mts';

const id = (n: number) => '10000000-0000-4000-8000-' + String(n).padStart(12,'0');
const form = 'visit', digest = 'a'.repeat(64), old = 'b'.repeat(64), other = 'c'.repeat(64);
const row = {ref:id(1),version:1};
const list = {action:'union', forms:[form,'tour'], state:null, query:'', limit:1, cursor:null};
const open = {action:'open',ref:id(1)};
const move = {action:'move',form,to:'handled',rows:[row]};
const note = {action:'note',form,row,value:'checked'};
function setup(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(),'record-ledger-'));
  const path = join(folder,'fixture.db');
  let db = new DatabaseSync(path);
  t.after(() => { db.close(); rmSync(folder,{recursive:true}); });
  const scope: RecordSourceV1['scope'] = {site:'example',stage:'test',database:id(80),generation:2,
    plugin:'forms',pin:formsPin,revision:old,candidate:'sha256:'+digest};
  const source: RecordSourceV1 = {v:1,scope,
    directory:[{form,name:'Visit',address:'/visit',digest},{form:'tour',name:'Tour',address:'/tour',digest:other}],
    schemas:[digest,old,other].map(d => ({form:d === other ? 'tour' : form,digest:d,questions:[
      {id:'who',label:d === old ? 'Original' : 'Current',kind:'line',required:true,role:'name'},
      {id:'email',label:'Reply',kind:'email',required:false,role:'address'},
      {id:'body',label:'Question',kind:'long',required:true,role:'longText'}
    ]})),
    rows:[1,2,3].map(n => ({ref:id(n),version:1,form:n === 2 ? 'tour' : form,digest:n === 1 ? old : n === 2 ? other : digest,
      state:'new',received:100,values:[n === 3 ? 'Hidden' : 'Visible','office@example.test','Private'],note:'',
      duplicate:n === 1 ? id(3) : null,history:[]}))};
  const entries = source.rows.map((r,i) => {
    const policy: Policy = {v:1,scope,form:r.form,digest:r.digest,notice:'Notice '+i,days:{unhandled:730,handled:365,spam:30}};
    const release: Release = {status:'active',policy,approval:policyDigest(policy)};
    return {ref:r.ref,receipt:id(30+i),release};
  });
  const a: ReviewV1 = {v:1,kind:'person',mode:'synthetic',scope,actor:id(9),session:id(10),grant:1,view:'inbox',expires:900000,
    forms:source.directory.map(d => ({form:d.form,digest:d.digest,revision:2,
      rows:d.form === form ? [id(1),id(4)] : [id(2)],rights:['read','handle'],operations:['forms.read','forms.note','forms.sort'],
      columns:['form','state','name','from','note','like','message'],metadata:['received','detail','counts','retention','history'],
      answers:source.schemas.filter(s => s.form === d.form).map(s => ({digest:s.digest,fields:['who','email']}))}))};
  const b = structuredClone(a);
  b.actor=id(11);
  b.session=id(12);
  b.forms[0]!.rows.push(id(3));
  const owner: OwnerReview = {owner:true,current:true,actor:id(13),scope,
    ceiling:{...a,actor:id(13),session:id(14),forms:a.forms.map(p => ({...p,rights:[],operations:[]}))}};
  seedLedger(db,source,entries,[a,b,owner]);
  function ask(q: object, who: ReviewV1|OwnerReview = a, attempt = 50, now = 500) {
    return ledgerRequest(db,who,JSON.stringify({v:1,...q}),now,id(attempt));
  }
  return { get db(){return db;}, reopen(){db.close();db=new DatabaseSync(path);}, ask,a,b,owner,source,entries };
}
test('SQL projects permitted answers and visible counts before union search, detail and duplicate links', t => {
  const {ask,b} = setup(t);
  const d = ask({action:'directory'});
  assert.deepEqual(d.forms.map((f:{total:number})=>f.total),[1,1]);
  for (const query of ['Hidden','Private','office','Original']) assert.equal(ask({...list,query}).status,'empty');
  const first = ask({...list,query:'visible'});
  assert.deepEqual(first.rows[0].summary,{name:'Visible'});
  const r = ask(open).row;
  assert.equal(r.answers[0].label,'Original');
  assert.equal(r.summary.address,'office@example.test');
  assert.equal(r.duplicate,undefined);
  assert.equal(ask(open,b).row.duplicate,id(3));
  assert.equal(ask({...open,ref:id(3)}).status,'unavailable');
  assert.equal(ask({...list,forms:[form,'absent']}).status,'forbidden');
  assert.equal(ask({...list,forms:[form,form]}).status,'invalid');
  assert.equal(ask({...open,columns:['note']}).status,'invalid');
});
test('review-specific quota and private union membership survive pressure, hidden moves, restart and arrivals', t => {
  const f=setup(t), {ask,b,db}=f;
  const next={...list,cursor:ask(list).cursor};
  assert.equal(ask(next,b).status,'expired');
  assert.equal(ask({...next,query:'changed'}).status,'stale');
  for (let i=0;i<40;i++) assert.equal(ask(list,b).status,'ok');
  assert.equal(db.prepare('SELECT count(*) AS n FROM tickets').get()!.n,33);
  assert.equal(ask({...move,rows:[{ref:id(3),version:1}]},b).results[0].result,'changed');
  // Simulate an external committed insert under an already reviewed reference.
  db.prepare(`INSERT INTO receipts SELECT ?,?,form,digest,200,deadline+100,policy_digest,policy,initial,NULL,NULL
    FROM receipts WHERE ref=?`).run(id(4),id(34),id(1));
  db.prepare("INSERT INTO records VALUES (?,1,'new','')").run(id(4));
  db.prepare('INSERT INTO answers SELECT ?,ordinal,field,role,question,value FROM answers WHERE ref=?').run(id(4),id(1));
  f.reopen();
  assert.equal(ask(list).rows[0].ref,id(4));
  assert.equal(ask(next).rows[0].ref,id(2));
  assert.equal(ask({...move,form:'tour',rows:[{ref:id(2),version:1}]},b,51).status,'ok');
  assert.equal(ask(next).status,'stale');
});
test('authenticated current owner derives read only, revoked or mismatched authority cannot replay', t => {
  const {ask,owner,a,db}=setup(t);
  assert.equal(ask(open,owner).row.version,1);
  for (const q of [move,note]) assert.equal(ask(q,owner).status,'forbidden');
  for (const action of ['delete','export']) assert.equal(ask({action,form,row},owner).status,'forbidden');
  assert.equal(ask(open,{...owner,current:false}).status,'unavailable');
  assert.equal(ask(open,{...owner,scope:{...owner.scope,site:'other'}}).status,'unavailable');
  assert.equal(ask(open,{...a,grant:2}).status,'forbidden');
  assert.equal(ask(move).status,'ok');
  db.exec('UPDATE reviews SET enabled=0');
  assert.equal(ask(move).status,'forbidden');
  assert.equal(ask(open,owner).status,'forbidden');
});
test('batch CAS, exact restart replay, fresh Undo and immutable receipt policy', t => {
  const f=setup(t), {ask,a}=f;
  const initial=ask(open).row.original;
  const batch={...move,rows:[row,{ref:id(3),version:1},{ref:id(4),version:1}]};
  const result=ask(batch);
  assert.deepEqual(result.results.map((x:{result:string})=>x.result),['changed','unavailable','unavailable']);
  f.reopen();
  assert.deepEqual(ask(batch),result);
  assert.equal(ask({...batch,to:'spam'}).status,'stale');
  assert.equal(ask(move,a,51).results[0].result,'stale');
  const undo={action:'undo',form,row:{...row,version:2},token:result.results[0].undo};
  assert.equal(ask(undo,a,52).results[0].version,3);
  assert.equal(ask(undo,a,53).status,'expired');
  const r=ask(open).row;
  assert.deepEqual(r.original,initial);
  assert.equal(r.reviewTransition,true);
  assert.deepEqual(r.history,[{at:500,action:'move'},{at:500,action:'undo'}]);
  assert.equal(initial.deadline,100+730*86400000);
  assert.throws(()=>f.db.exec("UPDATE receipts SET deadline=deadline+1"));
  assert.throws(()=>f.db.exec('DELETE FROM receipts'));
});
test('audit refusal rolls back changes and attempt, note invalidates Undo, expiry forbids late use', t => {
  const {ask,a,db}=setup(t);
  db.exec("CREATE TRIGGER stop BEFORE INSERT ON audit BEGIN SELECT RAISE(ABORT,'stop'); END");
  assert.equal(ask(move).status,'unavailable');
  assert.equal(ask(open).row.version,1);
  assert.equal(db.prepare('SELECT count(*) n FROM attempts').get()!.n,0);
  db.exec('DROP TRIGGER stop');
  const token=ask(move).results[0].undo;
  const changed={...row,version:2};
  assert.equal(ask({...note,row:changed},a,51).results[0].version,3);
  assert.equal(ask(open).row.note,'checked');
  assert.equal(ask({action:'undo',form,row:changed,token},a,52).results[0].result,'stale');
  const next=ask({...move,to:'open',rows:[{...row,version:3}]},a,53).results[0];
  assert.equal(ask({action:'undo',form,row:{...row,version:4},token:next.undo},a,54,300500).status,'expired');
  assert.equal(ask(open,a,55,900000).status,'expired');
});
test('draft, altered wording, deadlines and unrelated scopes cannot replace approved policy', t => {
  const {source,entries,ask}=setup(t);
  const {release,receipt}=entries[0]!;
  const freeze=(r:Release)=>freezeReceipt(source.scope,source.rows[0]!,receipt,r);
  assert.throws(()=>freeze({...release,status:'draft'}));
  const policy=structuredClone(release.policy);
  policy.notice='Updated';
  assert.throws(()=>freeze({...release,policy}));
  policy.days.unhandled=90;
  const revised=freeze({...release,policy,approval:policyDigest(policy)});
  assert.equal(revised.deadline,100+90*86400000);
  assert.equal(ask(open).row.original.notice,'Notice 0');
  policy.scope.stage='dev';
  assert.throws(()=>freeze({...release,policy,approval:policyDigest(policy)}));
  policy.days.unhandled=731;
  assert.throws(()=>policyDigest(policy));
});
test('one approval per schema and release, inconsistent first admissions leave no partial schema', t => {
  const {source,entries,a}=setup(t);
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  source.rows.push({...source.rows[0]!,ref:id(4)});
  const policy={...entries[0]!.release.policy,notice:'Other text'};
  entries.push({ref:id(4),receipt:id(34),release:{status:'active',policy,approval:policyDigest(policy)}});
  assert.throws(()=>seedLedger(db,source,entries,[a]));
  assert.equal(db.prepare("SELECT count(*) n FROM sqlite_master WHERE type='table'").get()!.n,0);
});
test('approved placements are distinct from legacy unknown source, reduced fields and operation ceilings hold', t => {
  const {source,entries,a}=setup(t);
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const p=a.forms[0]!;
  p.operations=['forms.read','forms.sort'];
  p.columns=['form','state','from'];
  p.metadata=['detail','received'];
  p.answers=[];
  const placement={form,digest,path:'/also'};
  const first=entries.map(e=>e.ref===id(3)?{...e,sourcePath:'/also'}:e);
  assert.throws(()=>seedLedger(db,source,first,[a],[{...placement,path:'//outside'}]));
  seedLedger(db,source,first,[a],[placement]);
  const ask=(q:object)=>ledgerRequest(db,a,JSON.stringify({v:1,...q}),500,id(51));
  const d=ask({action:'directory'}).forms[0];
  assert.deepEqual(d.placements,['/visit','/also']);
  assert.equal('total' in d,false);
  const result=ask(open).row;
  assert.equal(result.sourcePath,null);
  assert.deepEqual(result.answers,[]);
  assert.deepEqual(result.summary,{});
  assert.equal('original' in result,false);
  assert.equal(ask({...list,forms:[form],query:'visible'}).status,'empty');
  assert.equal(ask(note).status,'forbidden');
  assert.equal(ask(move).results[0].result,'changed');
});

test('an external future receipt blocks only its own authorized changes, including after restart', t => {
  const f=setup(t), {db,ask,a}=f;
  assert.equal(ask(open,a,50,501).status,'ok');
  db.prepare(`INSERT INTO receipts SELECT ?,?,form,digest,800,deadline+700,policy_digest,policy,initial,NULL,NULL
    FROM receipts WHERE ref=?`).run(id(4),id(34),id(1));
  db.prepare("INSERT INTO records VALUES (?,1,'new','')").run(id(4));
  const future={ref:id(4),version:1};
  const batch={...move,rows:[future,row,{ref:id(3),version:1},{ref:id(99),version:1}]};
  const result=ask(batch,a,51,600);
  assert.deepEqual(result.results.map((x:{result:string})=>x.result),['stale','changed','unavailable','unavailable']);
  assert.equal(ask({...note,row:future},a,52,601).results[0].result,'stale');
  assert.equal(db.prepare('SELECT count(*) n FROM audit WHERE ref=?').get(id(4))!.n,0);
  f.reopen();
  assert.deepEqual(ask(batch,a,51,800),result);
  assert.equal(ask({...note,row:future},a,53,800).results[0].version,2);
  assert.equal(f.db.prepare('SELECT at FROM audit WHERE ref=?').get(id(4))!.at,800);
  assert.equal(ask(open,a,54,799).status,'unavailable');
});
test('future audit blocks move, note and Undo without consuming the ticket or affecting hidden rows', t => {
  const {ask,db,a,b}=setup(t);
  const token=ask(move).results[0].undo;
  db.prepare('UPDATE audit SET at=800 WHERE ref=?').run(row.ref);
  const changed={...row,version:2};
  const undo={action:'undo',form,row:changed,token};
  for (const [i,q] of [undo,{...note,row:changed},{...move,to:'open',rows:[changed]}].entries())
    assert.deepEqual(ask(q,a,51+i,600).results,[{ref:row.ref,result:'stale'}]);
  assert.equal(db.prepare('SELECT count(*) n FROM audit').get()!.n,1);
  const hidden={ref:id(3),version:1};
  assert.equal(ask({...move,rows:[hidden]},b,55,600).results[0].result,'changed');
  db.prepare('UPDATE audit SET at=900 WHERE ref=?').run(hidden.ref);
  const denied=ask({...move,rows:[{...hidden,version:2},{ref:id(98),version:2}]},a,56,600);
  assert.deepEqual(denied.results.map((x:{result:string})=>x.result),['unavailable','unavailable']);
  assert.equal(ask(undo,a,51,800).results[0].result,'stale');
  assert.equal(ask(undo,a,57,800).results[0].version,3);
  assert.equal(ask(undo,a,58,800).status,'expired');
});
test('disabled export and delete require both the exact operation and the matching right', t => {
  const {source,entries,a}=setup(t);
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const right=structuredClone(a), operation=structuredClone(a), both=structuredClone(a);
  for (const x of [right,both]) x.forms[0]!.rights.push('export','delete');
  for (const x of [operation,both]) x.forms[0]!.operations.push('forms.export','forms.delete');
  seedLedger(db,source,entries,[a,right,operation,both]);
  for (const action of ['delete','export']) {
    const wire=JSON.stringify({v:1,action,form,row});
    for (const review of [a,right,operation]) assert.equal(ledgerRequest(db,review,wire,500).status,'forbidden');
    assert.deepEqual(ledgerRequest(db,both,wire,500),{v:1,status:'off'});
  }
  assert.equal(db.prepare('SELECT count(*) n FROM records').get()!.n,source.rows.length);
  assert.equal(db.prepare('SELECT count(*) n FROM attempts').get()!.n,0);
});
