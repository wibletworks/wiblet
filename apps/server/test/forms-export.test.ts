import test from 'node:test';
import assert from 'node:assert/strict';
import { formsPin, queryOf } from '../src/installed-forms-read.ts';
import { exportInput, exportQuery, projectExport, type ExportGrant } from '../src/forms-export.ts';

const subject={...formsPin,actor:'person',site:'site',stage:'test' as const,revision:'a'.repeat(64),binding:'b'.repeat(64)};
const input={v:1,stage:'test',action:'export',thing:'question',revision:subject.revision,offset:0,snapshot:'',personal:false};
const parse=(change={})=>exportQuery(JSON.stringify({...input,...change}));
const rows=Array.from({length:11},(_,i)=>({ref:'00000000-0000-4000-8000-'+String(i).padStart(12,'0'),version:1,form:'question'}));
const grant:ExportGrant={...subject,enabled:true,major:1,operation:'forms.export',thing:'question',
  read:true,export:true,personal:[],expires:Date.now()+60000,withdrawn:new AbortController().signal,rows};
const page={result:'page' as const,rows:rows.slice(0,10).map(({ref,version,form})=>({ref,version,
  values:{form,state:'new',message:'=1+2',note:'private',from:'synthetic@example.invalid'}}))};

test('export requires its own exact operation and bounded request',()=>{
  assert.throws(()=>queryOf(JSON.stringify(input)));
  for(const change of [{stage:'prod'},{thing:'other'},{offset:1},{offset:10},{snapshot:subject.binding},
    {personal:'false'},{limit:100},{columns:['note']},{site:'other'},{action:'records'}])
    assert.throws(()=>parse(change));
  assert.deepEqual(exportInput(parse()),{columns:['form','state'],offset:0,limit:10});
});

test('held site, actor, package, stage, form, session, expiry and explicit export right',()=>{
  for(const change of [{site:'other'},{actor:'other'},{stage:'prod'},{digest:'other'},{revision:'old'},
    {binding:'other'},{thing:'enquiry'},{operation:'forms.read'},{read:false},{export:false},
    {enabled:false},{expires:Date.now()},{withdrawn:AbortSignal.abort()},{rows:[...rows,rows[0]]},
    {rows:[...rows,{...rows[0],form:'enquiry'}]}])
    assert.throws(()=>projectExport(subject,parse(),{...grant,...change} as ExportGrant,page));
});

test('fixed JSON projection, personal scope and byte ceiling',()=>{
  const result=projectExport(subject,parse(),grant,page);
  assert.deepEqual(Object.keys(result.rows[0]!),['ref','version','form','state']);
  const q=parse({personal:true});
  assert.throws(()=>projectExport(subject,q,grant,page));
  const allowed={...grant,personal:['message']};
  const text=JSON.stringify(projectExport(subject,q,allowed,page));
  assert.ok(text.includes('"message":"=1+2"') && !text.includes('private') && !text.includes('example.invalid'));
  const large={...page,rows:page.rows.map(r=>({...r,values:{...r.values,message:'x'.repeat(15000)}}))};
  assert.throws(()=>projectExport(subject,q,allowed,large));
});

test('no missing, reordered, stale, cross-form or cross-revision pages',()=>{
  for(const changed of [page.rows.slice(1),page.rows.toReversed(),page.rows.map(r=>({...r,version:2})),
    page.rows.map(r=>({...r,values:{...r.values,form:'enquiry'}}))])
    assert.throws(()=>projectExport(subject,parse(),grant,{...page,rows:changed}));
  const first=projectExport(subject,parse(),grant,page);
  const q=parse({offset:first.next,snapshot:first.snapshot});
  const last={...page,rows:[{...page.rows[0]!,ref:rows[10]!.ref}]};
  assert.equal(projectExport(subject,q,grant,last).next,null);
  const changed=rows.map((r,i)=>i===1?{...r,version:2}:r);
  assert.throws(()=>projectExport(subject,q,{...grant,rows:changed},last));
  assert.throws(()=>projectExport(subject,q,{...grant,rows:rows.slice(0,10)},last));
});

import {formsExportOperation} from '../src/forms-export-operation.ts';
test('MCP registers a distinct export effect with no implicit retry',()=>{
  const {descriptor}=formsExportOperation({async hold(){throw Error('No grant');}});
  assert.equal(descriptor.id,'plugin.forms.export');
  assert.equal(descriptor.major,1);
  assert.deepEqual(descriptor.effects,['export']);
  assert.equal(descriptor.retry,'reconcile');
});

import {exportBinding} from '../src/forms-export-operation.ts';
import {composeOperations} from '../src/mcp/dispatch.ts';
import {resourceInventory} from '../../../internal/operations/registration.mts';
import {canonical,sha256} from '../../../internal/publishing/delivery.ts';
test('registered MCP export uses a saved selection and denies withdrawal and wrong stage',async()=>{
  const p={installation:'id',workspace:'main',site:'site',stage:'test' as const,agent:'person',
    sponsor:'owner',grant:'grant',client:'client'};
  const scope={...p,destination:'test',resource:'c'.repeat(64),restrictions:'d'.repeat(64),
    source:{kind:'core' as const,revision:exportBinding.revision}};
  const binding=sha256(canonical([p.installation,p.workspace,p.client,p.grant,p.agent,p.sponsor,
    scope.site,scope.stage,scope.resource,scope.restrictions]));
  const inventory=resourceInventory([exportBinding]);
  let live=true;
  const operation=formsExportOperation({async hold(_p,_d,target,use){
    return use({scope,saved,client:p.client,grant:p.grant,allowed:async()=>live,now:Date.now,
      transaction:target.action==='list'?undefined:{grant:{...grant,binding},page}});
  }});
  const saved=inventory.review(scope,"granular",[operation.descriptor],null);
  const api=composeOperations([operation],[]);
  const name=operation.descriptor.name;
  assert.deepEqual(await api({...p,stage:'production'}).list(),[]);
  assert.equal((await api(p).call(name,input)).status,'ok');
  assert.equal((await api(p).call(name,{...input,site:'other'})).status,'invalid');
  live=false;
  assert.deepEqual(await api(p).list(),[]);
  assert.equal((await api(p).call(name,input)).status,'denied');
});
