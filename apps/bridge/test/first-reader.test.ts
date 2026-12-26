import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readerCustody} from '../src/first-reader.ts';

function setup(refuse:string){
  const events:string[]=[],signal=new AbortController();
  function db(name:string){
    return {async query(sql:string){
      events.push(sql);
      return {command:'SELECT',rows:[{pid:41}],rowCount:refuse&&sql.includes(refuse)?0:1};
    },release(drop:boolean){assert.equal(drop,true);events.push(name+' destroyed');}};
  }
  const owner={signal:signal.signal,installation:'i',database:'db',site:'s',actor:'a',session:'id',epoch:'1:2'};
  const vault=readerCustody({owner,expires:Date.now()+20000,keeper:async()=>db('root')},'90001',{
    async open(name){assert.equal(name,'wb_forms_test_reader');return db('read');},
    async provisionScram(_db,name){events.push('provision '+name);},async close(){}
  });
  return {vault,events,root:db('root'),signal};
}
test('wrong system and custom defaults block setup before DDL, SCRAM and direct privileges checked',async()=>{
  for(const phase of ['pg_control_system','pg_default_acl','pg_authid']){
    const {vault,events,root}=setup(phase);
    await assert.rejects(vault.login.install(root));
    assert.equal(events.some(x=>x.includes('CREATE ROLE')),phase==='pg_authid');
    assert.equal(events.includes('provision wb_forms_test_reader'),phase==='pg_authid');
  }
});
test('reader needs a current limited login with a backend on that physical Test system',async()=>{
  for(const phase of ['pg_roles','pg_control_system','pg_stat_activity']){
    const {vault,events}=setup(phase);
    await assert.rejects(vault.reader());
    assert.equal(events.at(-1),'read destroyed');
    assert.equal(events.includes('root destroyed'),phase!=='pg_roles');
    assert.ok(!events.some(sql=>sql.startsWith('SELECT forms_access.step')));
  }
});
test('revocation retires only the reader login and locally stops further acquisition',async()=>{
  const {vault,events,signal,root}=setup('');
  await vault.login.install(root);
  const db=await vault.reader();db.release(true);
  signal.abort();
  await vault.login.retire(root);
  await assert.rejects(vault.reader());
  assert.equal(events.at(-1),'ALTER ROLE wb_forms_test_reader NOLOGIN PASSWORD NULL');
});
