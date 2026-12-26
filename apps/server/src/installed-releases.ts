import type {Host,Value} from '../../../internal/persistence/gateway.ts';
import {releaseService,type InstalledStage} from './mcp/stage-operations.ts';
import type {Publishing} from './releases/gateway.ts';

export type TestReleasePorts={
  installation:string;site:string;database:string;epoch:number;
  publishing:Publishing;
  // Supplies saved descriptor pins and current stage policy, including any
  // independent Bridge operator lease. Never derive rights from a tool list.
  authority:InstalledStage;
};
type Scope=Pick<TestReleasePorts,'installation'|'site'|'database'|'epoch'>;

// The release gateway translates some transaction failures into ordinary
// business answers. Roll the failed sub-operation back before it can do so.
export function releaseTurn(value:Value,signal:AbortSignal):Host {
  let busy=false;
  return {async transact(run){
    signal.throwIfAborted();
    if(busy)throw Error('Concurrent Test release transaction');
    busy=true;
    try{
      await value('SAVEPOINT installed_test_release',[]);
      try{
        const result=await run(value);
        signal.throwIfAborted();
        await value('RELEASE SAVEPOINT installed_test_release',[]);
        return result;
      }catch(error){
        await value('ROLLBACK TO SAVEPOINT installed_test_release',[]);
        await value('RELEASE SAVEPOINT installed_test_release',[]);
        throw error;
      }
    }finally{busy=false;}
  }};
}

export function installedReleases(scope:Scope,input:TestReleasePorts,signal:AbortSignal){
  signal.throwIfAborted();
  const {installation,site,database,epoch}=scope;
  if(!installation||!site||!database||!Number.isSafeInteger(epoch)||epoch<1 ||
    input.installation!==installation||input.site!==site||input.database!==database||input.epoch!==epoch||
    input.publishing.destination!=='test'||typeof input.authority?.holdFor!=='function')
    throw Error('Wrong Test release binding');
  const publishing:Publishing=Object.freeze({...input.publishing,testOwnerReleases:true});
  const authority=input.authority;
  const stageOperations:InstalledStage={bridge:authority.bridge===true,holdFor(value,inventory){
    const trusted=authority.holdFor(value,inventory);
    return {hold(p,d,target,run){
      signal.throwIfAborted();
      if(p.installation!==installation||p.workspace!=='main'||p.site!==site||p.stage!=='test')
        throw Error('Wrong Test principal');
      return trusted.hold(p,d,target,async h=>{
        signal.throwIfAborted();
        const bridge=d.id.startsWith('core.test.bridge.');
        const tx={...h.transaction};
        if(!bridge)tx.gateway=await releaseService(releaseTurn(value,signal),p,p.agent,publishing);
        const result=await run({...h,transaction:tx,allowed:async op=>
          !signal.aborted && (!bridge || stageOperations.bridge) && await h.allowed(op) && !signal.aborted});
        signal.throwIfAborted();
        return result;
      });
    }};
  }};
  const commands = publishing.folder ? { installation, site, epoch, publishing, signal } : undefined;
  return {publishing,stageOperations:{...stageOperations,commands}};
}
