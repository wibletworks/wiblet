import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {testFormsReader} from '../src/test-forms-reader.ts';
import {stageReader,formsOffer,formsPin} from '../../server/src/installed-forms-read.ts';

function fixture(){
  const session={actor:'person',id:'session',name:'Example'};
  const state={epoch:'2:3',generation:1,active:true,expires:Date.now()+60000,reads:0,audits:0,
    current:true,withdraw:new AbortController(),release:1};
  const owner={actor:session.actor,site:'site',installation:'installation',database:'test-db',
    epoch:state.epoch,session:session.id,signal:new AbortController().signal};
  async function value(sql:string,args:string[]){
    assert.equal(sql,'SELECT installation.hold_test_enrolment($1,$2,$3)');
    assert.deepEqual(args,['site','person','session']);
    return state.epoch;
  }
  const source=testFormsReader(owner,{async withGrant(scope,use){
    if(!state.active)return;
    await use({scope,operation:'forms.read',major:1,generation:state.generation,enabled:true,
      expires:state.expires,withdrawn:state.withdraw.signal,async current(){return state.current;},
      menu:{action:'menu',items:[{thing:'question',label:'Questions',tabs:[{id:'new',label:'New',tone:'busy'}]}]},
      async mapping(){return undefined;},
      async read(q){state.reads++;return {action:'records',complete:true,thing:q.thing,rows:[]};},
      async audit(){state.audits++;}
    });
  }});
  const reader=stageReader(source,{async withCurrent(_value,site,stage,use){
    return use({site,stage,state:'active',pin:{...formsPin,id:'forms'},generation:state.release,
      release:'b'.repeat(64),guideSeal:'c'.repeat(64)});
  }},owner.signal);
  const offer=(id=session.id)=>formsOffer(value,{...session,id},owner.site,reader);
  const binding=createHash('sha256').update('wiblet/forms/session/v1\0'+session.id).digest('hex');
  const read=(revision:string,thing='question',audit=true)=>reader.hold(value,
    {...formsPin,site:'site',stage:'test',actor:'person',binding,revision},
    {action:'records',page:'one',thing},async(data,grant,current,finish)=>{
      assert.equal(data.action,'records');assert.equal(grant.revision,revision);assert.ok(await current());
      if(audit)await finish();
    });
  const detail=(revision:string)=>reader.hold(value,{...formsPin,site:'site',stage:'test',actor:'person',binding,revision},
    {action:'detail',page:'one',thing:'question',ref:'00000000-0000-4000-8000-000000000001'},async()=>assert.fail());
  return {state,read,offer,detail};
}
test('central wrapper resolves the same held grant for discovery and delivery',async()=>{
  const {state,offer,read,detail}=fixture();
  const result=await offer();assert.ok(result);
  assert.equal(state.audits,0);
  assert.equal(await offer('other'),undefined);
  await assert.rejects(read(result.revision,'hidden'));
  await assert.rejects(detail(result.revision));
  assert.equal(state.reads,0);
  await read(result.revision);
  assert.equal(state.audits,1);
  await assert.rejects(read(result.revision,'question',false));
});
test('reapproval and release turnover invalidate discovery before row lookup',async()=>{
  const {state,offer,read}=fixture();
  for(const change of ['generation','release'] as const){
    const first=await offer();assert.ok(first);
    state[change]++;
    await assert.rejects(read(first.revision));
    assert.notEqual((await offer())?.revision,first.revision);
  }
  assert.equal(state.reads,0);
});
test('missing, withdrawn, expired, noncurrent and changed-tenure grants stay hidden',async()=>{
  for(const action of ['missing','withdraw','expiry','stale','owner']){
    const {state,offer,read}=fixture();
    const first=await offer();assert.ok(first);
    if(action==='missing')state.active=false;
    if(action==='withdraw')state.withdraw.abort();
    if(action==='expiry')state.expires=Date.now()-1;
    if(action==='stale')state.current=false;
    if(action==='owner')state.epoch='3:3';
    assert.equal(await offer(),undefined);
    await assert.rejects(read(first.revision));
    assert.equal(state.reads,0);
  }
});
