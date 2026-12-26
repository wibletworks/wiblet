import test from 'node:test';
import assert from 'node:assert/strict';
import type {Value} from '../../../internal/persistence/gateway.ts';
import {installedReleases,releaseTurn,type TestReleasePorts} from '../src/installed-releases.ts';

test('only an explicitly matched Test placement opts in to the owner gateway',()=>{
  const scope={installation:'i',site:'s',database:'db',epoch:3},controller=new AbortController();
  const input:TestReleasePorts={...scope,publishing:{destination:'test'} as TestReleasePorts['publishing'],
    authority:{bridge:false,holdFor(){return {hold(){throw Error('Missing operator');}};}}};
  for(const wrong of [{database:'unpaired'},{site:'other'},{installation:'new'},{epoch:2},
    {publishing:{destination:'production'} as TestReleasePorts['publishing']}]){
    assert.throws(()=>installedReleases(scope,{...input,...wrong},controller.signal));
  }
  const mount=installedReleases(scope,input,controller.signal);
  assert.equal(mount.publishing.testOwnerReleases,true);
  assert.equal(mount.publishing.destination,'test');
  assert.equal(mount.stageOperations.bridge,false);
  assert.equal(input.publishing.testOwnerReleases,undefined);
  controller.abort();
  assert.throws(()=>installedReleases(scope,input,controller.signal));
});

test('gateway refusals and withdrawal roll back the sub-operation on the same issuer connection',async()=>{
  const log:string[]=[];
  const value:Value=async sql=>{log.push(sql);return undefined;};
  const controller=new AbortController(),host=releaseTurn(value,controller.signal);
  await assert.rejects(host.transact(async run=>{
    assert.equal(run,value);await run('work',[]);throw Error('refused');
  }),/refused/);
  assert.deepEqual(log,['SAVEPOINT installed_test_release','work','ROLLBACK TO SAVEPOINT installed_test_release',
    'RELEASE SAVEPOINT installed_test_release']);
  assert.equal(await host.transact(async()=>42),42);
  await assert.rejects(host.transact(async()=>controller.abort()));
  assert.equal(log.at(-2),'ROLLBACK TO SAVEPOINT installed_test_release');
  assert.ok(!log.includes('COMMIT'));
});
