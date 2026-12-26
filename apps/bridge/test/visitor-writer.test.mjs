import test from 'node:test';
import assert from 'node:assert/strict';
import {visitorWriter} from '../src/visitor-writer.ts';

const login='login_'+'a'.repeat(44);
const area='p_test_'+'b'.repeat(40);
const target={area,database:'test-id',epoch:4,system:'123'};
const expires=Date.now()+60000;
function writer(name=login){
  return {async query(sql){
    assert.match(sql,/pg_current_xact_id/);
    return {rowCount:1,rows:[{login:name,pid:22,started:'instant',xid:'456'}]};
  }};
}
test('restricted operation requires a physically observed transaction and bounded SCRAM login',async()=>{
  for(const ok of [true,false,null]){
    let closed=false;
    const open=async()=>({async query(sql,args){
      assert.deepEqual(args,[22,'instant','456',login,target.database,4,'123',expires,area]);
      for(const field of ['a.backend_xid','a.backend_start','pg_control_system','rolvaliduntil','pg_auth_members','SCRAM-SHA-256','has_schema_privilege'])assert.ok(sql.includes(field));
      return {rowCount:1,rows:[{ok}]};
    },release(destroy){closed=destroy;}});
    const result=visitorWriter(writer(),open,target,expires);
    if(ok)assert.equal(await result,login);else await assert.rejects(result);
    assert.equal(closed,true);
  }
});
test('expired admission and substituted login stop before Keeper access',async()=>{
  let opened=false;
  const open=async()=>{opened=true;throw Error('unexpected Keeper access');};
  await assert.rejects(visitorWriter(writer('postgres'),open,target,expires));
  await assert.rejects(visitorWriter(writer(),open,target,0));
  assert.equal(opened,false);
});
