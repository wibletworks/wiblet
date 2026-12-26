// Keeper-only composition. Neither a settings file nor a request can supply these ports.
import {isDeepStrictEqual as same} from 'node:util';
import {heldPlan,provisionTestOff,type Supervisor} from './keeper-off.ts';
import {testOffRepository} from './test-off-repository.ts';
import {installedStage} from './installed-stage.ts';
import {privateSocket,runLive} from './live.ts';
import type {InstalledIntake} from './installed-visitor.ts';

type Source=Parameters<typeof installedStage>[0];
type Repository=Parameters<typeof testOffRepository>[1];
type Intake=Omit<InstalledIntake,'hold'>;
function requireTest(ok:unknown):asserts ok {if(!ok)throw Error('Private Test runtime unavailable');}

// A new repository is an explicit one-time operation. Startup never provisions,
// retries or signs an uncertain exchange as a side effect of opening a listener.
export async function prepareTestPackage(s:Supervisor,source:Repository,
    fresh?:Parameters<typeof provisionTestOff>[1]){
  const held=heldPlan(s);
  await held.current();
  if(fresh)await provisionTestOff(s,fresh);
  await held.current();
  const intent=await testOffRepository(s,source).prepare();
  await held.current();
  return {message:Buffer.from(intent.message),async record(signature:string){
    await held.current();
    const owner=await intent.record(signature);
    await held.current();
    return owner;
  }};
}

// Hold shutdown until the in-flight start has either failed or been stopped.
export async function supervised<T extends {stop():Promise<void>}>(signal:AbortSignal,
    start:()=>Promise<T>,check:()=>Promise<void>){
  signal.throwIfAborted();
  await check();
  signal.throwIfAborted();
  const running=await start();
  let closing:Promise<void>|undefined;
  function stop(){
    signal.removeEventListener('abort',lost);
    return closing??=running.stop();
  }
  function lost(){void stop().catch(()=>{});}
  signal.addEventListener('abort',lost,{once:true});
  try{
    signal.throwIfAborted();
    await check();
    signal.throwIfAborted();
    return {...running,stop};
  }catch(error){await stop();throw error;}
}

// Only the paired private management socket is available during OFF delivery.
// A successful return is not activation. Confirmed receipts are checked again
// by installedStage before the independent visitor listener can start.
export async function deliverTestPackage(s:Supervisor,folder:string,link:string,owner:Source['owner'],
    deliver:()=>Promise<Source['receipt']>){
  const {plan,current,fingerprint}=heldPlan(s);
  const check=async()=>{
    await current();
    requireTest(same(owner.binding.review,plan.review) &&
      await owner.binding.ownerCurrent(owner.binding.original.job,fingerprint));
  };
  privateSocket(link);
  const live=await supervised(s.signal,()=>runLive('test',folder,link,{owner}),check);
  try {
    const receipt=structuredClone(await deliver());
    await check();
    requireTest(receipt.job===owner.binding.original.job);
    return receipt;
  } finally {await live.stop();}
}

export async function openTestStage(s:Supervisor,source:Source){
  const {current,plan}=heldPlan(s);
  await current();
  requireTest(same(source.owner.binding.review,plan.review));
  const folder=source.folder;
  const stage=await installedStage(source);
  try {await current();} catch(error){stage.close();throw error;}
  const controller=new AbortController();
  function close(){
    s.signal.removeEventListener('abort',close);
    controller.abort();
    stage.close();
  }
  s.signal.addEventListener('abort',close,{once:true});
  if(s.signal.aborted){close();throw Error('Test supervisor withdrawn');}
  return {
    scope:structuredClone(stage.scope),store:stage.store,signal:controller.signal,close,
    supervise:stage.supervise,
    async startVisitor(link:string,visitors:string,intake:Intake,authority:AbortSignal){
      requireTest(link!==visitors);
      privateSocket(link);privateSocket(visitors);
      const {binding,project}=structuredClone({binding:intake.binding,project:intake.project});
      const hold=stage.visitor(binding,project);
      const testForms:InstalledIntake={binding,project,hold,connect:()=>intake.connect(),
        ...(intake.noticeTurn && intake.noticeIn ? {noticeTurn:intake.noticeTurn,noticeIn:intake.noticeIn}:{}),
        authorize:(...args)=>intake.authorize(...args)};
      return supervised(AbortSignal.any([controller.signal,authority]),
        ()=>runLive('test',folder,link,{visitors,testForms}),async()=>{
          await current();
          await stage.ports.disk(plan.review.pin);
        });
    },
  };
}
