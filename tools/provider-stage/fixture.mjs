import {relative} from 'node:path';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { noticeLinkIn } from '../../internal/plugin/provider-journal.mts';
import { stageProvider } from '../../internal/plugin/provider-stage.mts';
import { validatePlugins } from '../../internal/plugin/validate.mts';
import { providerOperation } from '../../apps/server/src/provider-settings.ts';
import { storeFormsReceiptIn } from '../../apps/bridge/src/forms-receipt.ts';
import { reviewedForms } from '../forms-notices/inputs.mjs';
import { capture } from '../forms-notices/recorder.mjs';

const forms = reviewedForms();
const question = forms.forms.find(x => x.id === 'question');
assert.equal(question.digest,'7c50295989f0675db3cb700ff2c93383646b321441cb987ea94d44a4cb55a27e');
const root=new URL('../../plugins/resend/',import.meta.url);
const resend=new Map(readdirSync(root,{recursive:true,withFileTypes:true}).filter(x=>x.isFile()).map(x=>{
  const file=x.parentPath+'/'+x.name;
  return [relative(root.pathname,file),readFileSync(file)];
}));

export function example(useResend=false) {
  const files=useResend?resend:capture;
  const provider = { ...validatePlugins([files])[0], contract:1 };
  const scope = { installation:randomUUID(),site:'example',source:{name:randomUUID(),stage:'test',epoch:3} };
  const who = { site:scope.site,actor:'agent',human:'owner',grant:'grant',issuer:'issuer' };
  const booking = { owner:who.human,release:randomUUID(),form:question.id,digest:question.digest,revision:7,
    policy:4,epoch:6,route:'c'.repeat(64),routeGeneration:2,expires:Date.now()+60000,generation:3 };
  const target = { ...who,stage:'test',booking };
  const state = { ready:true,valid:true,controller:new AbortController(),stage:structuredClone(forms.files) };
  const value = async (sql,args) => {
    if (sql.includes('wiblet people')) return;
    if (sql.includes('installation.site')) return scope.site;
    if (sql.includes('releases.destinations')) return 'test';
    if (sql.includes('clock_timestamp')) return args[1];
    assert.fail(sql);
  };
  const authorize = async (tx,request,actual) => {
    assert.equal(tx,value);
    assert.deepEqual(scope,actual);
    return { target:request,scope,profile:'b'.repeat(64),withdrawn:state.controller.signal,
      current:async()=>state.valid, ready:state.ready,
      consumer:{ pin:forms.identity,management:forms.files,stage:state.stage },
      provider:{ pin:provider,management:files,stage:structuredClone(files) } };
  };
  const api = db => stageProvider(db,scope,authorize);
  const operation = (db,action,expected) => providerOperation(value,api(db),who,action,
    expected ? { stage:'test',expected } : { stage:'test' },async()=>state.valid);
  async function admit(db,receipt,interrupt=()=>{}) {
    const {form,digest,revision,policy,release,expires} = booking;
    const fields={from:'test@example.invalid',message:'Synthetic question'};
    const saved=await storeFormsReceiptIn(db,{form,digest,key:randomUUID(),from:null,fields},
      {form,receipt,rush:false,at:new Date().toISOString()},
      {kind:'add',target:'enquiry',cells:{form,state:'new',...fields}},
      {scope,release,activation:9,policy,revision,form,digest,expires,
        notification:{value,target,authorize},withdrawn:state.controller.signal,current:()=>state.valid,clock:Date.now,
        reopenIn:async()=>({management:forms.files,stage:forms.files}),
        insertIn:async()=>{interrupt();return {number:'1',ref:randomUUID()};}});
    const link=await noticeLinkIn(db,saved);
    return {...saved,...link,key:link.job};
  }
  return {scope,target,authorize,booking,operation,admit,state,value,provider,
    pending:(db,key,patch={})=>api(db).pendingIn(value,{...target,...patch},key)};
}
