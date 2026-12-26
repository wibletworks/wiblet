// Service-free check against the released OFF inventory and generic provider registry.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { dirname,join } from 'node:path';
import { mkdir,mkdtemp,rm,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { installOff,installedOff } from '../../internal/plugin/store.mts';
import { validatePlugins } from '../../internal/plugin/validate.mts';
import { historicalForms, reviewedForms } from './inputs.mjs';
import { installedFormNotice,noticeFingerprint } from '../../apps/server/src/installed-form-notice.ts';
import { formNotifications } from '../../internal/plugin/form-notifications.mts';
import { schedule,tick,advance,restoreJob } from '../../apps/bridge/src/jobs.ts';
import { notice } from '../../internal/plugin/providers.mts';

import { capture } from './recorder.mjs';

const forms=reviewedForms();
const [provider]=validatePlugins([capture]);

test('historical and current Forms pins stay distinct with the same declarations and examples',()=>{
  const old=historicalForms();
  assert.equal(old.pin.version,'1.1.0');
  assert.equal(forms.pin.version,'1.1.1');
  assert.notEqual(old.pin.digest,forms.pin.digest);
  assert.deepEqual(validatePlugins([forms.files],[old.pin]),[forms.pin]);
  assert.deepEqual(forms.manifest,{...old.manifest,version:'1.1.1'});
  assert.deepEqual([...forms.files.keys()].sort(),[...old.files.keys()].sort());
  for(const {id} of old.forms) {
    const name='site/'+id+'.ts.example';
    assert.deepEqual(forms.files.get(name),old.files.get(name));
    const previous=old.forms.find(f=>f.id===id), current=forms.forms.find(f=>f.id===id);
    assert.notEqual(current.digest,previous.digest);
    assert.deepEqual(current,{...previous,digest:current.digest});
  }
  for(const [pkg,other] of [[old,forms],[forms,old]]){
    for(const name of pkg.manifest.guides){
      const altered=new Map(pkg.files);
      altered.set(name,other.files.get(name));
      assert.throws(()=>validatePlugins([altered],[pkg.pin]),/same version with different bytes/);
    }
  }
});

test('registered OFF packages, owner-scoped Test mock, claim race and recovery',async t=>{
  const root=await mkdtemp(join(tmpdir(),'forms-recorder-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const store=join(root,'store');
  await mkdir(store,{mode:0o700});
  const packages=[[forms.pin,forms.files],[provider,capture]];
  for(const [pin,files] of packages){
    const folder=join(root,pin.id);
    for(const [name,bytes] of files){
      const dest=join(folder,name);
      await mkdir(dirname(dest),{recursive:true,mode:0o700});
      await writeFile(dest,bytes,{flag:'wx',mode:0o400});
    }
    assert.deepEqual(await installOff(store,folder,pin.digest),{...pin,state:'off'});
  }
  const before=await installedOff(store);
  assert.deepEqual(before.map(p=>p.state),['off','off']);
  const site='example',owner=randomUUID(),session={id:randomUUID(),actor:owner};
  const source={stage:'test',name:randomUUID(),epoch:3}, release=randomUUID(),installation=randomUUID();
  const consumer=forms.identity, clock=()=>({wall:1000,up:1000,boot:'synthetic'});
  const {authority}=formNotifications({site,stage:'test'},consumer,
    forms.forms.map(f=>({form:f.id,digest:f.digest})),{});
  const grants=new Map(),records=new Map(),queue=new Map(),packets=new Map();
  let ownerCurrent=true,active=true,restored=false,loseAck=false,withdraw=false,changed=false;
  const abort=new AbortController();
  const host={async transact(use){
    let people=false,destination=false;
    return use(async (sql,args)=>{
      if (sql.includes('wiblet people')) {people=true;return;}
      assert.ok(people);
      if (sql.includes('installation.site')) return site;
      if (sql.includes('destinations')) {destination=true;return 'test';}
      assert.ok(destination);
      if (sql.includes('hold_form_notice_mock')) {
        const [id,who,place,instance,key,fingerprint]=args;
        return active && ownerCurrent && id===session.id && who===owner && place===site &&
          instance===installation && grants.get(key)===fingerprint ? fingerprint:undefined;
      }
      assert.match(sql,/clock_timestamp/);
      return args[1];
    });
  }};
  const lease={site,source,release,policy:4,generation:5,get restored(){return restored;},
    withdrawn:abort.signal,receipt:async id=>records.get(id)};
  const inputs={host,authority,session,clock,holdStage:run=>run(lease),
    async reopen(pin){
      // Main exposes an inventory only. Supply the separately reviewed test
      // snapshot after checking its exact current OFF pin. No store internals.
      const entry=(await installedOff(store)).find(item=>item.digest===pin.digest);
      assert.deepEqual(entry,{...pin,state:'off'});
      const [,bytes]=packages.find(([item])=>item.digest===pin.digest);
      const p={pin,state:entry.state,files:new Map(bytes)};
      if (changed) p.files.set('guides/use.md',Buffer.from('different'));
      return p;
    },
    async store(scope,cmd){
      const row=queue.get(cmd.key);
      assert.deepEqual(scope,source);
      if (cmd.action==='recordSend') assert.equal(cmd.request,packets.get(cmd.key));
      const next=advance(row,{...scope,key:cmd.key,revision:cmd.revision},cmd.action,clock());
      if (!next) return null;
      queue.set(cmd.key,next);
      if (withdraw && next.state==='sending') abort.abort();
      if (loseAck && next.state==='done') throw Error('acknowledgement lost');
      return next;
    }};
  const registrations=forms.forms.map(({id:form,digest})=>({site,owner,installation,release,source,form,digest,
    routeGeneration:2,route:randomBytes(32).toString('hex'),policy:4,generation:5,revision:2,epoch:6,expires:61000,
    consumer,provider:{...provider,contract:1}}));
  const make=registration=>installedFormNotice({...inputs,registration});
  const [a,b]=registrations;
  const first=make(a),second=make(b);
  const resolve=worker=>worker.withAdmission(async()=>true);
  assert.equal(await resolve(first),undefined);
  grants.set(a.form,noticeFingerprint(a));
  assert.equal(await resolve(second),undefined);
  assert.equal(await resolve(installedFormNotice({...inputs,registration:a,session:{...session,actor:randomUUID()}})),undefined);
  assert.throws(()=>make({...a,source:{...source,stage:'production'}}));
  grants.set(b.form,noticeFingerprint(b));
  // Even a fresh owner approval cannot substitute a release number for the
  // independently locked registry generation or the current policy revision.
  for(const changed of [{...a,generation:9},{...a,policy:5}]){
    grants.set(a.form,noticeFingerprint(changed));
    assert.equal(await resolve(make(changed)),undefined);
  }
  grants.set(a.form,noticeFingerprint(a));
  async function book(r,worker) {
    return worker.withAdmission(async bind=>{
      const {form,digest,route,revision,epoch,policy}=r;
      const receipt=randomUUID();
      let packet,decision,ticket;
      const db={async query(sql,args){
        if(sql.startsWith('SELECT p.generation')) return {rowCount:1,rows:[{generation:5,external:true}]};
        if(sql.startsWith('SELECT restored_from')) return {rowCount:1,rows:[{restored_from:null}]};
        if(sql.startsWith('INSERT INTO job_trial.jobs')) packet=args[2];
        else if(sql.startsWith('INSERT INTO notice_trial.decisions')) decision=args[3];
        else assert.fail(sql);
        return {rowCount:1};
      }};
      const admit=bind({template:notice.template,
        gate:{status:'eligible',revision,route:{generation:2,approval:route}},
        reserveMockIn:async(client,outbox)=>{assert.equal(client,db);ticket=outbox;}});
      const act=admit({check:()=>({fine:true}),run:async client=>assert.equal(client,db)},
        {site,name:source.name,stage:source.stage,consumer});
      await act.run(db,{form,digest},{form,receipt,rush:false,at:new Date(1000).toISOString()});
      assert.equal(ticket.payload,packet);
      const job={site,source,owner,release,form,digest,route,revision,epoch,policy,decision};
      records.set(decision.job,structuredClone(job));
      const [claim]=tick(source,[schedule(source,decision.job,'external',1000)],clock());
      queue.set(decision.job,claim);packets.set(decision.job,packet);
      return [job,claim];
    });
  }
  await assert.rejects(book(b,first),/unavailable/);
  assert.equal(await resolve(make({...a,routeGeneration:3})),undefined);
  let escaped;
  await first.withAdmission(async (_,valid)=>{escaped=valid;assert.equal(valid(),true);});
  assert.equal(escaped(),false);
  await assert.rejects(first.withAdmission(async()=>{active=false;}),/unavailable/);
  active=true;
  const one=await book(a,first),two=await book(b,second);
  assert.equal(await first.run(...two),'held');
  const historical=structuredClone(records.get(one[1].key));
  records.set(one[1].key,{...historical,form:b.form});
  assert.equal(await first.run(...one),'held');
  assert.equal(queue.get(one[1].key).state,'claimed');
  records.set(one[1].key,historical);
  const other=make(a);
  assert.deepEqual((await Promise.all([first.run(...one),other.run(...one)])).sort(),['recorded','stale']);
  assert.deepEqual([...first.captures(),...other.captures()],[one[0].decision.job]);
  assert.equal(await make(a).run(...one),'stale');
  for (const set of [v=>active=!v,v=>ownerCurrent=!v,v=>restored=v,v=>changed=v]) {
    set(true);assert.equal(await second.run(...two),'held');set(false);
  }
  const fresh={...source,name:randomUUID(),epoch:4};
  const recovered=restoreJob(source,fresh,two[1]);
  assert.equal(recovered.state,'unknown');
  assert.equal(await second.run(two[0],recovered),'held');
  assert.deepEqual(second.captures(),[]);
  loseAck=true;
  assert.equal(await second.run(...two),'unknown');
  assert.equal(await make(b).run(...two),'stale');
  assert.deepEqual(second.captures(),[two[0].decision.job]);
  loseAck=false;
  const revoked=await book(a,first);
  withdraw=true;
  assert.equal(await first.run(...revoked),'unknown');
  assert.equal(queue.get(revoked[1].key).state,'unknown');
  assert.equal(first.captures().includes(revoked[1].key),false);
  assert.deepEqual(await installedOff(store),before);
});
