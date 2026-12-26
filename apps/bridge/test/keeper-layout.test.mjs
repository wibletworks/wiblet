import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewedForms,historicalForms} from '../../../tools/forms-notices/inputs.mjs';
import {testLayout,prepareLayoutIn} from '../src/keeper-layout.ts';
import {instant} from '../src/clock.ts';
const database='33e74155-9516-48ea-bb83-253f2458a871';
const {files}=reviewedForms();
const target={database,...testLayout(database,files),form:'question',policy:1,message:'synthetic'};
test('signed layout inputs are package and Test database specific',()=>{
  assert.equal(target.schema,'ddb1b29e3867e1cc5bc7cf7f842c4cf1fe7f7fefaa8206af27f2647199b17a29');
  assert.equal(target.layout,'107e6f13476332390435dc099c10d72ec7541365486a9afbccbdc8499d88afd3');
  assert.notEqual(testLayout(database.replace('33','34'),files).layout,target.layout);
  assert.throws(()=>testLayout(database,historicalForms().files));
  assert.throws(()=>testLayout(database,new Map(files).set('other',Buffer.from('extra'))));
});
async function turn(mode,sql){
  const db={async query(q){
    sql.push(q);
    if(q.includes('SELECT y.wall'))return {rows:mode==='missing'?[]:[{...instant(),fresh:mode==='expired'?0:60}]};
    if(q.includes('pg_default_acl'))return {rows:[{ok:mode!=='defaults'}]};
    if(q.includes('storage-v2'))return {rows:[{snapshot:'catalog',bad_acl:mode==='drift',unexpected:false}]};
    return {rows:[],rowCount:1};
  }};
  return prepareLayoutIn(db,mode==='wrong'?{...target,layout:'0'.repeat(64)}:target,files,async()=>{
    if(mode==='revoked')throw Error('withdrawn');
  });
}
test('scripted transaction refuses wrong plan, authority, policy and ACLs',async()=>{
  for(const mode of ['wrong','revoked','missing','expired','defaults','drift']){
    const sql=[];
    await assert.rejects(turn(mode,sql));
    assert.ok(!sql.some(q=>q.startsWith('INSERT INTO plugin_control')));
    if(!['defaults','drift'].includes(mode))assert.ok(!sql.some(q=>q.includes('CREATE SCHEMA')));
  }
});
test('scripted creation only prepares storage with two unassigned roles',async()=>{
  const sql=[];
  const result=await turn('ok',sql);
  assert.equal(result.area,target.area);
  assert.equal(sql.filter(q=>q.startsWith('CREATE ROLE')&&q.includes(' NOLOGIN NOINHERIT')).length,2);
  assert.ok(sql.some(q=>q.includes('plugin_control.hold_witness TO wiblet_test_keeper')));
  assert.ok(!sql.some(q=>q.includes('GRANT SELECT(plugin,layout)')));
  assert.ok(sql.some(q=>q.includes('FOR SHARE OF b,y,t,s,j,d,p,h,c')));
  assert.ok(sql.every(q=>!q.includes('INSERT INTO plugin_ops.current_release')&&!q.includes('INSERT INTO live.policy')));
});
