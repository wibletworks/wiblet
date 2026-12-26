import test from 'node:test';
import assert from 'node:assert/strict';
import {installedCall,type InstalledOperations} from '../../src/mcp/installed-routes.ts';
import {installedSelector} from '../../src/mcp/installed-paths.ts';
import type {Host} from '../../../../internal/persistence/gateway.ts';
import type {StageLease} from '../../src/mcp/stage-operations.ts';

test('installed Test selector is inert until a live stage lease is mounted, and rechecks the creator',async()=>{
  let owner=true, reads=0;
  const database:Host={transact:fn=>fn(async sql=>{
    if(sql.includes('SELECT d.sponsor'))return owner?'owner':undefined;
    if(sql.includes('held_owner_chain'))return JSON.stringify({owner:'1',credentials:'2',at:Date.now(),
      links:[{agent:'a',issuer:null,expires:'never'}]});
    throw Error('Unexpected statement');
  })};
  const settings={installation:'i',origin:'http://localhost',identity:{current:async()=>null},
    drafts:{} as InstalledOperations['drafts']} as InstalledOperations;
  const id=installedSelector('/api/agent/test/release/history')!;
  assert.equal(id,'core_test_release_history_v1');
  assert.equal(installedSelector('/api/agent/production/release/history'),undefined);
  const call=()=>installedCall(settings,database,'site','a',id,{destinationId:'test'});
  assert.deepEqual(await call(),{status:'denied'});
  settings.stageOperations={bridge:false,holdFor(_value,inventory){
    return {async hold(p,d,_target,use){
      const scope={...p,destination:'test',resource:'stage',restrictions:'b'.repeat(64),source:{kind:'core' as const,revision:d.revision}};
      const gateway={async releases(stage:string){assert.equal(stage,'test');reads++;return [];}} as unknown as StageLease['gateway'];
      return use({scope,transaction:{principal:p,destination:'test',gateway:gateway!},client:p.client,grant:p.grant,
        allowed:async op=>op.name===id,now:Date.now,saved:inventory.review(scope,'granular',[d],null)});
    }};
  }};
  const listed=await installedCall(settings,database,'site','a','list',{});
  assert.ok('tools' in listed && listed.tools.some(t=>t.name===id));
  assert.equal(reads,0);
  assert.deepEqual(await call(),{status:'ok',output:{releases:[]}});
  owner=false;
  assert.deepEqual(await call(),{status:'denied'});
  assert.equal(reads,1);
});
