import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,realpath,chmod,rm,writeFile,readFile,symlink} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {strictSessions} from '../src/identity.ts';
import {prepareInstalled} from '../src/installed-management.ts';
import {installedTestRuntime} from '../src/installed-test.ts';
import {currentIssued,type ApprovedIssuer} from '../src/mcp/installed-https.ts';
import {privateSocket} from '../../bridge/src/live.ts';
import {supervised} from '../../bridge/src/test-runtime.ts';
import {mappedField,detachedPages} from '../src/seo/test-release.ts';

test('supervisor stops exactly once on withdrawal even during startup',async()=>{
  let stopped=0;
  const controller=new AbortController();
  const launch=async()=>({async stop(){stopped++;}});
  const running=await supervised(controller.signal,launch,async()=>{});
  controller.abort();
  await running.stop();
  assert.equal(stopped,1);
  await assert.rejects(supervised(controller.signal,launch,async()=>{}));
  const other=new AbortController();
  await assert.rejects(supervised(other.signal,async()=>{other.abort();return launch();},async()=>{}));
  assert.equal(stopped,2);
});

test('no incoming settings bind Test ports, cross-installation rejected before setup',async()=>{
  const start=prepareInstalled({port:0,listen:'127.0.0.1'});
  for(const extra of [{seo:{}},{testForms:{}},{forms:{}},{manual:{}}])
    assert.throws(()=>start({database:{},...extra} as unknown as Parameters<typeof start>[0]),/Expected installed/);
  await assert.rejects(installedTestRuntime({installationId:'a'} as Parameters<typeof start>[0],
    {supervisor:{plan:{review:{installation:'b'}}}} as Parameters<typeof installedTestRuntime>[1]),/Wrong Test/);
});

test('private Test socket preflight never unlinks a file or accepts a directory alias',async t=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'wb-private-')));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await chmod(root,0o700);
  const socket=join(root,'test.sock'),verify=privateSocket(socket);
  await writeFile(socket,'retained');
  assert.throws(verify);
  assert.throws(()=>privateSocket(socket));
  assert.equal(await readFile(socket,'utf8'),'retained');
  await symlink(root,join(root,'alias'));
  assert.throws(()=>privateSocket(join(root,'alias','unused')));
  await chmod(root,0o750);
  assert.throws(()=>privateSocket(join(root,'other')));
});

test('missing, partial or incomplete MFA schema never grants strict admission',async()=>{
  function db(enabled:boolean,marker:boolean,enrolment:boolean,count=1){
    return {query:async()=>({rows:[{enabled,marker,enrolment}],rowCount:count})} as unknown as Parameters<typeof strictSessions>[0];
  }
  assert.equal(await strictSessions(db(false,false,false)),false);
  await assert.rejects(strictSessions(db(false,false,false),true));
  await assert.rejects(strictSessions(db(false,true,true)));
  await assert.rejects(strictSessions(db(true,true,true,0)));
  assert.equal(await strictSessions(db(true,true,true),true),true);
});

test('issued grants require a matching creator, client, stage and live credential epoch',async()=>{
  const principal={installation:'home',site:'site',workspace:'main',stage:'test',grant:'grant',
    client:'client',agent:'agent',sponsor:'person'} as const;
  const issued={principal,ownerEpoch:1n,credentialsEpoch:2n,mode:'owner-v1'} as const;
  const source={readIssued:async()=>issued} as unknown as ApprovedIssuer;
  const binding={creatorId:'person',grantId:'grant',clientId:'client'};
  const live=async()=>JSON.stringify({owner:'1',credentials:'2',at:1,links:[{agent:'agent',issuer:null,expires:'never'}]});
  assert.deepEqual(await currentIssued(live,source,binding,'home','site'),issued);
  for(const patch of [{creatorId:'else'},{clientId:'different'},{grantId:'other'}])
    assert.equal(await currentIssued(live,source,{...binding,...patch},'home','site'),null);
  assert.equal(await currentIssued(live,source,binding,'home','other'),null);
  assert.equal(await currentIssued(async()=>undefined,source,binding,'home','site'),null);
  assert.equal(await currentIssued(async()=>JSON.stringify({...JSON.parse(await live()),credentials:'3'}),source,binding,'home','site'),null);
});

test('SEO rejects ambiguous draft and mode bindings',()=>{
  const row={path:'/home',draft:'draft',route:'route',field:'title',column:'title',modeColumn:'mode'} as const;
  assert.deepEqual(mappedField([row],row),row);
  assert.equal(mappedField([row,{...row,draft:'other'}],row),undefined);
  assert.equal(mappedField([{...row,modeColumn:'title'}],row),undefined);
  assert.equal(mappedField([row],{...row,path:'/other'}),undefined);
});

test('parser configures offline isolation and rejects a blocked request before output',async()=>{
  let block:()=>Promise<void>,closed=0;
  const parser=await detachedPages({async newContext(options){
    assert.deepEqual(options,{offline:true,serviceWorkers:'block',acceptDownloads:false});
    return {async route(glob,callback){assert.equal(glob,'**/*');block=()=>callback({async abort(){}});},
      async newPage(){return {async setContent(text){assert.match(text,/default-src 'none'/);},
        async evaluate(){await block();return {} as never;}};},async close(){closed++;}};
  }},new AbortController().signal);
  await assert.rejects(parser.parse('<title>Test</title>'),/Offline parser/);
  await parser.close();await parser.close();
  assert.equal(closed,1);
});
