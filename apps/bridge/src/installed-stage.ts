// Private supervisor only. No request supplies a store path, release plan or approval.
import { isDeepStrictEqual as same } from 'node:util';
import { createHash } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { forms111, testFormsPin } from '../../../internal/bridge/forms-pin.ts';
import { reopenOff } from '../../../internal/plugin/store.mts';
import type { Host } from '../../../internal/plugin/stage-host.mts';
import type { PackageDecision } from '../../../internal/plugin/stage-transition.mts';
import { mountedOwner, type StageOwner } from '../../../tools/plugin-sdk/owner-mount.mts';
import { inspectionFingerprint } from '../../../tools/plugin-sdk/paired-off.mts';
import { stageExchange } from '../../../tools/plugin-sdk/stage-receipt.mts';
import type { Action } from '../../../tools/plugin-sdk/stage-exchange.mts';
import { selfFile, reachFile } from './folder.ts';
import { visitorBuild, type InstalledIntake } from './installed-visitor.ts';

type Evidence = Parameters<Extract<Action,{mode:'read'}>['compare']>[0];
type Source = {
  owner:StageOwner; folder:string; managementStore:string;
  receipt:PackageDecision['receipt'];
};
function need(value:unknown):asserts value {
  if (!value) throw Error('Confirmed Test installation unavailable');
}

// Reopen a confirmed install. The acquisition login never becomes a visitor
// connection. Do not expose a comparison made before successful read rollback.
export async function installedStage(input:Source) {
  const {owner,folder,managementStore}=input, store=join(folder,'plugins');
  const {off,close}=mountedOwner(owner);
  const r=structuredClone(off.review), fingerprint=inspectionFingerprint(r);
  const {installation,owner:actor,epoch,site,database,admin,bridge,pin,policy}=r;
  const receipt=structuredClone(input.receipt);
  async function current() {
    need(inspectionFingerprint(off.review)===fingerprint && off.original.job===receipt.job &&
      await off.ownerCurrent(receipt.job,fingerprint));
    const local=selfFile.read(folder), reach=reachFile.read(folder);
    need(local?.stage==='test' && local.key.public===bridge && local.admin===admin && local.epoch===epoch &&
      reach?.stage==='test' && reach.established && reach.database==='wiblet_test' &&
      reach.user==='wiblet_test_live' && reach.name===database);
  }
  async function copies() {
    await current();
    const [a,b]=await Promise.all([stat(store),stat(managementStore)]);
    need(a.dev!==b.dev || a.ino!==b.ino);
    const [stage,management]=await Promise.all([reopenOff(store,pin),reopenOff(managementStore,pin)]);
    need(same(stage,management));
    await current();
    return {stage:stage.files,management:management.files};
  }
  async function read() {
    await current();
    let saved:Evidence|undefined;
    const confirmed=await stageExchange(off.host,()=>off.connect(),off.review,off.original,{
      mode:'read',async compare(value){
        need(!saved && same(receipt,{job:value.job.job,request:value.receipt.request,
          generation:value.receipt.generation,proof:value.receipt.proof,sourcePin:value.installed.sourcePin}));
        saved=structuredClone(value);
        return true;
      },
    });
    need(confirmed && saved);
    await current();
    return saved;
  }
  try {
    need(testFormsPin(pin) && pin.digest===forms111);
    const first=await read();
    await copies();
    const anchor={inventory:r.generation,fingerprint,ask:first.ask.signature,answer:first.answer.signature};
    const ports:Pick<Host,'disk'|'anchor'|'exchange'>={
      async disk(expected) {
        need(same(expected,pin));
        await copies();
        return {...pin,state:'off'};
      },
      async anchor(){await current(); return {...anchor};},
      async exchange(action){
        need(action.mode==='read');
        const evidence=await read();
        need(same(evidence,first));
        const accepted=await action.compare(evidence);
        await current();
        return accepted===true;
      },
    };
    const scope={installation,site,stage:'test' as const,database,epoch,owner:actor,ownerSpki:r.ownerSpki,
      publisher:pin.publisher,id:pin.id};
    return {ports,close,store,scope:structuredClone(scope),
      async reviewVisitor(project:InstalledIntake['project']){
        const source=structuredClone(project);
        const {stage,management}=await copies();
        const evidence=await read();
        need(same(evidence,first));
        const {snapshot,once}=visitorBuild({stage:'test',epoch,owner:actor,admin,bridge},
          evidence,management,stage,source);
        await current();
        return structuredClone({build:snapshot.digest,forms:snapshot.forms,once});
      },
      // Only Keeper supplies current authority and the independently verified release plan.
      // Closing and withdrawing must remain possible after the acquisition channel expires.
      supervise(trusted:Omit<Host,keyof typeof ports>):Host {
        return {...ports,signal:trusted.signal,connect:()=>trusted.connect(),plan:()=>trusted.plan(),
          question:c=>trusted.question(c),...(trusted.enquiry ? {enquiry:(c:string)=>trusted.enquiry!(c)} : {}),
          async current(){
            const held=structuredClone(await trusted.current());
            if (held && 'action' in held && held.action==='open-submissions') {
              await current();
              const plan=trusted.plan(), release=plan.release, d=held.decision;
              need(same(d.scope,scope) && same(d.receipt,receipt) && same(d.pin,pin) &&
                held.once===JSON.parse(first.ask.text).once && held.policy===policy &&
                plan.installation===installation && plan.epoch===epoch && plan.policy===policy &&
                release.stage==='test' && release.site===site && release.database===database &&
                same(release.pin,pin) && release.candidate===held.candidate &&
                release.generation===d.release.generation &&
                createHash('sha256').update(plan.message).digest('hex')===d.release.bundle);
            }
            return held;
          }};
      },
      // testIntake repeats the transaction fence around the real operation.
      visitor(approved:InstalledIntake['binding'],project:InstalledIntake['project']):InstalledIntake['hold'] {
        const binding=structuredClone(approved), source=structuredClone(project);
        const {generation,candidate,build,once}=binding;
        need(same(binding,{installation,site,database,owner:actor,stage:'test',epoch,admin,bridge,
          generation,candidate,policy,build,once}) && Number.isSafeInteger(generation) && generation>0 &&
          /^sha256:[a-f0-9]{64}$/.test(candidate));
        return async db=>{
          const {ask,answer}=first;
          const {management,stage}=await copies();
          const compiled=visitorBuild(binding,{ask,answer},management,stage,source);
          need(compiled.once===once && compiled.snapshot.digest===build);
          const result=await db.query(`SELECT form_receipts.hold($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
            AND form_receipts.hold_install($3,$7,$11,$12,$13,$14,$15,$16) AS admitted`,
            [site,database,generation,candidate,policy,build,once,installation,epoch,actor,
              receipt.job,receipt.proof,fingerprint,ask.signature,answer.signature,r.generation]);
          need(result.rowCount===1 && result.rows[0].admitted===true);
          await current();
          return {binding:{...binding},exchange:structuredClone({ask,answer}),management,stage};
        };
      },
    };
  } catch { close(); throw Error('Confirmed Test installation unavailable'); }
}
