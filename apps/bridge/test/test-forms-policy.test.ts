import {test} from 'node:test';
import assert from 'node:assert/strict';
import {confirmTestPolicy,onlyForms} from '../src/test-forms-policy.ts';
import type {Policy} from '../src/live.ts';
const old={wall:1000,up:1000,boot:'first'},moment={wall:1100,up:1100,boot:'first'};
const published:Policy={number:17,fresh:30,open:{question:{to:'forms.send',low:3}}};
function harness(){
  let now={wall:1150,up:1150,boot:'first'},updates=0,missing=false;
  const client={async query(sql:string,args:unknown[]){
    if(sql.startsWith('SELECT')){
      assert.match(sql,/current_database\(\)='wiblet_test'/);
      assert.match(sql,/NOT EXISTS \(SELECT FROM live.connections/);
      assert.match(sql,/FOR UPDATE OF p/);
      assert.deepEqual(args,[17,30]);
      return {rowCount:missing?0:1,rows:[{...old,open:published.open}]};
    }
    assert.match(sql,/^UPDATE live.policy SET wall=\$1,up=\$2,boot=\$3\s+WHERE/);
    assert.deepEqual(args,[1100,1100,'first',17,30,published.open,1000,1000]);
    updates++;
    return {rowCount:1,rows:[]};
  }};
  return {run:(policy=published,stamp=moment)=>confirmTestPolicy(client as never,17,policy,stamp,()=>now),
    change:(edit:Partial<typeof now>)=>{now={...now,...edit};},missing:()=>{missing=true;},updates:()=>updates};
}
test('a fresh authenticated unchanged Forms policy advances clocks alone',async()=>{
  const f=harness();
  assert.deepEqual(await f.run(),{number:17});
  assert.equal(f.updates(),1);
});
test('expiry, previous boot, stale moment and wall clock rollback cannot revive a policy',async()=>{
  for(const edit of [{wall:31000},{up:31001},{boot:'second'},{wall:1099},{up:180}]){
    const f=harness();f.change(edit);
    await assert.rejects(f.run());
    assert.equal(f.updates(),0);
  }
  await assert.rejects(harness().run(published,old));
});
test('different targets, changed limits, secret connections and stale versions require a new decision',async()=>{
  assert.equal(onlyForms({}),false);
  for(const edit of [{number:16},{connections:{}},{open:{question:{to:'forms.send',low:4}}},
      {open:{enquiry:{to:'forms.send'}}},{open:{question:{to:'other.send'}}}]){
    const f=harness();
    await assert.rejects(f.run({...published,...edit}));
    assert.equal(f.updates(),0);
  }
  const f=harness();f.missing();await assert.rejects(f.run());assert.equal(f.updates(),0);
});
