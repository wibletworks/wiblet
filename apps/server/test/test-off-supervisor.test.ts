import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {relative,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {forms111} from '../../../internal/bridge/forms-pin.ts';
import {localFormsReview as inspect} from '../src/test-off-supervisor.ts';

import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
const tmp=mkdtempSync(join(tmpdir(),'wb-kit-test-'));
after(()=>rmSync(tmp,{recursive:true,force:true}));
execFileSync(process.execPath,[fileURLToPath(new URL('../../../tools/plugin-sdk/build.mjs',import.meta.url)),join(tmp,'kit')],
 {env:{...process.env,PATH:fileURLToPath(new URL('../node_modules/.bin/',import.meta.url))+':'+process.env.PATH}});
const kit=await import(pathToFileURL(join(tmp,'kit/index.mjs')).href);
const localFormsReview=(input:Parameters<typeof inspect>[0],destination:Parameters<typeof inspect>[1])=>inspect(input,destination,kit);
const root=fileURLToPath(new URL('../../../plugins/forms-1.1.1/',import.meta.url));
function capture(){
  const files=new Map<string,Buffer>();
  for(const file of readdirSync(root,{recursive:true,withFileTypes:true}))if(file.isFile()){
    const path=join(file.parentPath,file.name);
    files.set(relative(root,path),readFileSync(path));
  }
  const entry={id:'forms',publisher:'wiblet-works',version:'1.1.1',digest:forms111,
    required:true,source:{kind:'local',path:'plugins/forms-1.1.1'}};
  const manifest=JSON.stringify({format:1,plugins:[entry]});
  return {files,manifest,sourcePin:'a'.repeat(64)};
}
const scope={site:'site',database:'33e74155-9516-48ea-bb83-253f2458a871',generation:0,epoch:1,stage:'test'} as const;
test('current five-file Forms package generates a deterministic pending acquisition with both validators',()=>{
  const project=capture();
  assert.equal(project.files.size,5);
  const one=localFormsReview(project,scope);
  assert.match(one.request,/^[a-f0-9]{64}$/);
  assert.equal(localFormsReview(capture(),scope).request,one.request);
  assert.notEqual(localFormsReview(capture(),{...scope,epoch:2}).request,one.request);
  assert.notEqual(localFormsReview({...capture(),sourcePin:'b'.repeat(64)},scope).request,one.request);
});
test('changed package, wrong release pin, production and incomplete snapshots stop before provisioning',()=>{
  const changed=capture();
  changed.files.set('guides/use.md',Buffer.from('changed'));
  assert.throws(()=>localFormsReview(changed,scope));
  const old=capture();
  old.manifest=old.manifest.replace('1.1.1','1.1.0');
  assert.throws(()=>localFormsReview(old,scope));
  assert.throws(()=>localFormsReview(capture(),{...scope,stage:'production'}));
  assert.throws(()=>localFormsReview({...capture(),files:new Map()},scope));
});

import {approveDelivery,deliveryMessage} from '../src/test-off-approval.ts';
import {generateKeyPairSync,sign,randomUUID} from 'node:crypto';
import {testPlanMessage} from '../../bridge/src/keeper-off.ts';
import {inspectionFingerprint} from '../../../tools/plugin-sdk/paired-off.mts';
test('the signed Test plan cannot stand in for independent delivery approval',async()=>{
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  const review={installation:randomUUID(),site:'site',owner:'owner',database:scope.database,epoch:1,generation:1,
    admin:'admin',bridge:'bridge',ownerSpki:publicKey.export({format:'der',type:'spki'}).toString('base64url'),
    policy:1,sourcePin:'a'.repeat(64),request:localFormsReview(capture(),scope).request,
    pin:{publisher:'wiblet-works',id:'forms',version:'1.1.1',digest:forms111},operations:['forms.read'],expires:Math.floor(Date.now()/1000)+120};
  const systems={test:'7000000000000000001',management:'7000000000000000002',production:'7000000000000000003'};
  const plan={review,systems};
  const signature=sign(null,testPlanMessage(plan),privateKey);
  const s={plan,trusted:publicKey,signal:new AbortController().signal,signature:signature.toString('hex'),
    current:async()=>assert.fail('must not use the database')};
  const owner={session:{actor:'owner',id:'session'},epoch:'1:1'};
  const decision={action:'install-off',job:'b'.repeat(64),fingerprint:inspectionFingerprint(review)} as const;
  const delivery=deliveryMessage(s,owner,decision);
  assert.notDeepEqual(delivery,testPlanMessage(plan));
  await assert.rejects(approveDelivery({} as never,s,owner,decision,signature),/explicit owner approval/);
  assert.throws(()=>deliveryMessage(s,owner,{...decision,fingerprint:'c'.repeat(64)}));
  assert.throws(()=>deliveryMessage(s,{...owner,session:{actor:'other',id:'s'}},decision));
  assert.throws(()=>testPlanMessage({review,systems:{...systems,production:systems.test}}));
});
