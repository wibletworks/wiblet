// Trusted caller only. No CLI options, HTTP handlers, package execution or network fetch.
import {isDeepStrictEqual as same} from 'node:util';
import {realpathSync} from 'node:fs';
import {relative} from 'node:path';
import type {Pool} from 'pg';
import {sessionHost,PEOPLE_TURN} from './database.ts';
import type {Session} from './identity.ts';
import {sendOwnerChange} from './off-owner.ts';
import {heldPlan,type Supervisor,type Login} from '../../bridge/src/keeper-off.ts';
import {testReaderVault} from '../../bridge/src/test-visitor-vault.ts';
import {firstReader} from '../../bridge/src/first-reader.ts';
import {openTestStage,prepareTestPackage,deliverTestPackage} from '../../bridge/src/test-runtime.ts';
import {listenTestOwner,type TestTLS} from './test-owner-https.ts';
import {installedStage} from '../../bridge/src/installed-stage.ts';
import {installedTestRuntime} from './installed-test.ts';
import {readProjectPluginLock,inspectProjectPlugins} from '../../../internal/plugin/project-lock.mts';
import {reopenOff,registerOff} from '../../../internal/plugin/store.mts';
import {forms111,testFormsPin} from '../../../internal/bridge/forms-pin.ts';
type Kit=Pick<typeof import('../../../tools/plugin-sdk/index.mjs'),'planProject'>;
import {requestAcquisition,type Host} from '../../../tools/plugin-sdk/acquisition.mts';
import {deliverDecision,type ManagementOwner} from '../../../tools/plugin-sdk/owner-mount.mts';
import {withStageReceipt,stageExchange} from '../../../tools/plugin-sdk/stage-receipt.mts';
import {sendReviewedOff} from '../../../tools/plugin-sdk/signed-sender.mts';

type Runtime=Parameters<typeof installedTestRuntime>[1];
type Repository=Parameters<typeof prepareTestPackage>[1];
type Receipt=Runtime['exchange']['receipt'];
type Keeper=NonNullable<Parameters<typeof prepareTestPackage>[2]>;
type Project={manifest:string;files:ReadonlyMap<string,Uint8Array>;sourcePin:string};
type Scope=Repository['snapshot']['input']['scope'];
type Owner={session:Session;drafts:Pool;epoch:string};
type Vault=Keeper & {open(role:Login):ReturnType<Repository['open']>};
export type OffSupervisor={
  supervisor:Supervisor;owner:Owner;vault:Vault;project:Project;kit:Kit;
  folder:string;peerFolder:string;socket:string;managementStore:string;
};
function need(ok:unknown):asserts ok{if(!ok)throw Error('Test OFF admission refused');}


export function localFormsReview(project:Project,scope:Scope,kit:Kit){
  const host:Host={readProjectPluginLock,inspectProjectPlugins,planProject:kit.planProject,isAddress:()=>false};
  const {manifest,files,sourcePin}=structuredClone(project);
  const lock=readProjectPluginLock(manifest),entry=lock.plugins[0];
  need(scope.stage==='test'&&lock.plugins.length===1&&entry?.required&&entry.source.kind==='local'&&
    testFormsPin(entry)&&entry.digest===forms111);
  const input={scope:structuredClone(scope),manifest,inventory:[],configuredGit:[],
    captures:[{origin:'source' as const,id:entry.id,source:entry.source,sourcePin,files}]};
  const snapshot={input,repositories:new Map()};
  const review=requestAcquisition(host,input,snapshot.repositories);
  need(review.status==='pending-owner');
  return {host,request:review.identity,snapshot};
}

// The session, tenure and credential epoch are from the original authenticated
// approval. A returning owner cannot revive that decision.
export function ownerAdmission(actor:Owner,site:string){
  const session=Object.freeze({...actor.session}),epoch=actor.epoch;
  const base=sessionHost(actor.drafts,session,PEOPLE_TURN);
  const held:ReturnType<typeof sessionHost>={transact:run=>base.transact(async v=>{
    const check=async()=>{
      need(await v('SELECT installation.site()',[])===site &&
        await v('SELECT identity.hold_agent_session($1,$2)',[session.id,session.actor])==='t' &&
        /^[1-9][0-9]*:[1-9][0-9]*$/.test(epoch) &&
        await v('SELECT hold_credential_owner($1,$2)',[site,session.actor])===epoch);
    };
    await check();
    const answer=await run(v);
    await check();
    return answer;
  })};
  const auth:Repository['auth']={current:()=>held.transact(async()=>session),
    site:()=>held.transact(async()=>site),held(s){need(same(s,session));return held;}};
  return {auth,held,session};
}

export async function beginOff(source:OffSupervisor){
  const {supervisor,vault,folder,peerFolder,socket,managementStore}=source;
  const {plan,current,fingerprint}=heldPlan(supervisor),r=plan.review;
  const {auth,held,session}=ownerAdmission(source.owner,r.site);
  need(r.owner===session.actor && r.sourcePin===source.project.sourcePin && r.policy>0);
  for(const a of [folder,peerFolder,managementStore]){
    need(realpathSync(a)===a);
    for(const b of [folder,peerFolder,managementStore])if(a!==b)need(relative(a,b).startsWith('../'));
  }
  need(new Set([folder,peerFolder,managementStore]).size===3);
  const {host,snapshot,request}=localFormsReview(source.project,{site:r.site,stage:'test',
    database:r.database,epoch:r.epoch,generation:r.generation-1},source.kit);
  need(request===r.request);
  await current();
  await auth.current();
  const intent=await prepareTestPackage(supervisor,{auth,host,snapshot,open:role=>vault.open(role)},vault);
  return {message:Buffer.from(intent.message),async record(signature:string){
    const owner=await intent.record(signature);
    const {binding}=owner,{job}=binding.original;
    const connect=()=>binding.connect();
    need(await withStageReceipt(binding.host,connect,r,binding.original,async evidence=>
      evidence.receipt.job===job&&evidence.installed.digest===r.pin.digest));
    await current();
    const files=snapshot.input.captures[0]!.files;
    await registerOff(managementStore,new Map([...files].map(([path,data])=>[path,Buffer.from(data)])),r.pin);
    const copy=await reopenOff(managementStore,r.pin);
    const decision={action:'install-off' as const,job,fingerprint};
    let attempted=false;
    return {decision:Object.freeze({...decision}),async deliver(approval:Pick<ManagementOwner,'connection'|'signOwner'>){
      need(!attempted);
      attempted=true;
      const receipt=await deliverTestPackage(supervisor,folder,socket,owner,async()=>{
        const management={...approval,folder:peerFolder,socket,job,review:r};
        const result=await deliverDecision(management,session,r.site,held,JSON.stringify(decision),
          supervisor.signal,async(sender,action)=>{
            need(action==='install-off');
            await current();
            if(await sendOwnerChange(sender,action)!=='committed')return 'reconcile';
            const answer=await sendReviewedOff({...sender,store:managementStore,async approved(v,id,actor){
              await current();
              need(same(await sender.heldDecision(v,id,actor),{action,stage:'test',job,fingerprint,epoch:r.epoch}));
              return {action,stage:'test',job,fingerprint,pin:structuredClone(r.pin)};
            }});
            return answer.status==='confirmed-off'&&same(answer.pin,r.pin)?'committed':'reconcile';
          });
        if(result!=='committed')throw Error('Reconcile OFF decision before continuing');
        let saved:Receipt|undefined;
        need(await stageExchange(binding.host,connect,r,binding.original,{mode:'read',async compare(e){
          need(e.job.job===job&&e.receipt.request===request&&same(await reopenOff(managementStore,r.pin),copy));
          saved={job,request,generation:e.receipt.generation,proof:e.receipt.proof,sourcePin:e.installed.sourcePin};
          return true;
        }}));
        await current();
        need(saved);
        return saved;
      });
      const exchange={owner,folder,managementStore,receipt};
      return {receipt:structuredClone(receipt),
        async reviewReader(keeper:Runtime['keeper'],location:{directory:string;port:number},expires:number,signal:AbortSignal){
          await current();
          await auth.current();
          need(expires<=r.expires*1000&&!signal.aborted);
          const stage=await openTestStage(supervisor,exchange);
          try{
            const host=stage.supervise(keeper),selection=await host.current();
            need(selection&&'stamp' in selection&&selection.stamp.active&&same(selection.stamp.scope,stage.scope)&&
              same(selection.stamp.active.receipt,receipt)&&same(selection.stamp.active.pin,r.pin));
            const stop=AbortSignal.any([signal,stage.signal,host.signal,supervisor.signal]);
            const login=await testReaderVault(supervisor,()=>vault.connect(),location.directory,location.port);
            const review=firstReader({owner:{installation:r.installation,database:r.database,site:r.site,
              actor:session.actor,session:session.id,epoch:source.owner.epoch,signal:stop},
              management:held,host,stamp:selection.stamp,witness:selection.witness,expires,
              keeper:()=>vault.connect()},plan.systems.test,login);
            let used=false;
            return {message:review.message,async approve(signature:Buffer){
              need(!used&&!stop.aborted);
              used=true;
              try{
                await current();
                const reader=await review.approve(signature);
                return {reader,async revoke(){
                  try{await review.revoke();}finally{stage.close();await login.close();}
                }};
              }catch(error){stage.close();await login.close();throw error;}
            },cancel(){need(!used);used=true;stage.close();}};
          }catch(error){stage.close();throw error;}
        },
        async prepareLayout(input:import('./prepare-layout.ts').LayoutSource){
          await current();
          await auth.current();
          const {prepareLayout}=await import('./prepare-layout.ts');
          return prepareLayout(source,exchange,input);
        },
        async prepareIntake(input:import('./first-intake.ts').IntakeSource){
          const {prepareIntake}=await import('./first-intake.ts');
          return prepareIntake(source,exchange,input);
        },
        async startOwnerHttps(installation:Parameters<typeof installedTestRuntime>[0],
            options:Omit<Runtime,'exchange'|'supervisor'|'ownerConnections'>&{issuer:NonNullable<Runtime['issuer']>},tls:TestTLS){
          await current();
          await auth.current();
          return listenTestOwner(installation,{...options,supervisor,exchange},tls);
        },
        async reviewVisitor(project:Parameters<Awaited<ReturnType<typeof installedStage>>['reviewVisitor']>[0]){
          await current();
          await auth.current();
          const stage=await installedStage(exchange);
          try{
            const result=await stage.reviewVisitor(project);
            await current();
            await auth.current();
            return result;
          }finally{stage.close();}
        },
        async start(installation:Parameters<typeof installedTestRuntime>[0],
          options:Omit<Runtime,'exchange'|'supervisor'>){
        await current();
        await auth.current();
        return installedTestRuntime(installation,{...options,supervisor,exchange});
      }};
    }};
  }};
}
