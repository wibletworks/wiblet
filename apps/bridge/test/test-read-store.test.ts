import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {readIntent,verifyRead,restrictedReadStore} from '../src/test-read-store.ts';
import {forms111} from '../../../internal/bridge/forms-pin.ts';

function trial(){
  const pair=generateKeyPairSync('ed25519');
  const owner={site:'site',actor:'owner',installation:'install',database:'db',session:'person',
    epoch:'1:1',signal:new AbortController().signal};
  const stamp={scope:{installation:'install',site:'site',owner:'owner',stage:'test' as const,database:'db',
    id:'forms',publisher:'wiblet-works',epoch:1,ownerSpki:pair.publicKey.export({format:'der',type:'spki'}).toString('base64url')},
    revision:2,active:{pin:{publisher:'wiblet-works',id:'forms',version:'1.1.1',digest:forms111},
      release:{generation:1,bundle:'release'},receipt:{generation:1,job:'job',request:'ask',sourcePin:'source',proof:'proof'}}};
  const witness={receipt:'receipt',ref:'item',number:'1',digest:'form',candidate:'candidate',schema:'schema',
    layout:'layout',policy:1,bindingHash:'binding',authorityHash:'authority'};
  const intent=readIntent(owner,stamp,witness,Date.now()+30000,'a'.repeat(64));
  const state={role:true,generation:1,ops:[] as string[],destroyed:false,abort:new AbortController(),audit:true};
  const connect=async()=>({async query(sql:string,args?:unknown[]){
    const op=String(args?.[1]??sql.split(' ')[0]);state.ops.push(op);
    const data=op==='check'?{generation:state.generation,intent}:op==='mapping'?{ref:'item',version:2}:
      op==='detail'?{ref:'item',version:2,state:'new',message:'Example'}:op==='records'?[]:state.audit;
    return {command:op,rows:[{data}],rowCount:sql.includes('pg_roles')&&!state.role?0:1};
  },release(drop:boolean){state.destroyed=drop;}});
  const store=restrictedReadStore(connect,Buffer.alloc(32),intent,state.abort.signal);
  return {owner,stamp,witness,pair,intent,state,store};
}
test('separate owner signature covers session, witness and activation',()=>{
  const {pair,intent,owner,stamp,witness}=trial();
  const sig=sign(null,Buffer.from(JSON.stringify(intent)),pair.privateKey);
  verifyRead(intent,sig);
  for(const change of [{...intent,expires:intent.expires+1},{...intent,subject:{...intent.subject,binding:'other'}},
    {...intent,witness:{...witness,ref:'other'}},{...intent,stamp:{...stamp,revision:3}}])
    assert.throws(()=>verifyRead(change,sig));
  assert.throws(()=>readIntent({...owner,database:'other'},stamp,witness,intent.expires,intent.nonce));
  assert.throws(()=>readIntent(owner,stamp,witness,Date.now()-1,intent.nonce));
});
test('restricted transaction holds mapping then delivery audit before commit',async()=>{
  const {store,state,intent}=trial();
  await store.withGrant(intent.subject,async held=>{
    const query={action:'detail',thing:'question',page:'one',ref:'item'} as const;
    await held.mapping(query.thing,query.ref);
    assert.equal((await held.read(query)).action,'detail');
    assert.ok(await held.current());
    await held.audit(query);
  });
  assert.deepEqual(state.ops.slice(-6),['mapping','detail','check','audit-detail','check','COMMIT']);
  assert.ok(state.destroyed);
});
test('wrong role, missed audit, failed audit, withdrawal, stale decision and other form never commit',async()=>{
  for(const reason of ['role','skip','audit','withdraw','generation','form']){
    const {store,state,intent}=trial();
    state.role=reason!=='role';state.audit=reason!=='audit';
    await assert.rejects(store.withGrant(intent.subject,async held=>{
      const query={action:'records',thing:reason==='form'?'other':'question',page:'one'} as const;
      await held.read(query);
      if(reason==='withdraw')state.abort.abort();
      if(reason==='generation')state.generation++;
      if(reason!=='skip')await held.audit(query);
    }));
    assert.ok(state.destroyed&&!state.ops.includes('COMMIT'));
  }
});
