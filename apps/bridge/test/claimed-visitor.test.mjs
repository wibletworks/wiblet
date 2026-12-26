import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {guardedVisitor} from '../src/claimed-visitor.ts';
const hash=s=>createHash('sha256').update(s).digest('hex');
const prepared={area:'p_test_'+hash('database').slice(0,40),layout:hash('ddl'),physical:hash('approved')};
function example(){
  const login='login_'+hash('login').slice(0,44);
  let snapshot='approved',acl=false,turns=0,live=true;
  const db={async query(text,params){
    assert.match(text,/pg_auth_members/);
    assert.equal(params[0],prepared.area);
    return {rows:[{snapshot,bad_acl:acl,unexpected:false}]};
  }};
  const visitor=guardedVisitor({binding:{},project:{},async authorize(){
    turns++;
    return {operation:[{layout:prepared.layout}],grant:{login,grant:{layout:prepared.layout},async fence(client){
      assert.equal(client,db);
      turns++;
    }},async review(){return 'approved';},receipt:{notification:null}};
  }},prepared,async()=>{if(!live)throw Error('stopped');},async()=>login);
  return {db,visitor,drift(){snapshot='changed';},overgrant(){acl=true;},close(){live=false;},count:()=>turns};
}
test('physical drift, overgrant or withdrawal denies before a restricted operation',async()=>{
  for(const kind of ['drift','overgrant','close']){
    const f=example();
    f[kind]();
    await assert.rejects(f.visitor.authorize(f.db,{},{}));
    assert.equal(f.count(),0);
  }
});
test('rechecks use the exact operation client and reject mid-operation drift',async()=>{
  const f=example();
  const auth=await f.visitor.authorize(f.db,{},{});
  assert.equal(await auth.review(f.db),'approved');
  await assert.rejects(auth.grant.fence({...f.db}));
  await auth.grant.fence(f.db);
  f.drift();
  await assert.rejects(auth.review(f.db));
  await assert.rejects(auth.grant.fence(f.db));
  assert.equal(f.count(),2);
});
