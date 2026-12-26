// In-process, private Test supervisor. The caller holds owner and pairing authority.
// The three signing operations are distinct. No owner key enters the repository.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual as same} from 'node:util';
import {heldPlan,testLogin,type Login,type Supervisor} from './keeper-off.ts';
import {reviewIntent,writeIntent,type Boundary} from '../../../tools/plugin-sdk/intent-writer.mts';
import {managementRoute} from '../../../tools/plugin-sdk/management.mts';
import type {Client} from '../../../tools/plugin-sdk/postgres-off.mts';
import type {StageOwner} from '../../../tools/plugin-sdk/owner-mount.mts';
import type {OwnerScope} from '../../../tools/plugin-sdk/owner-session.mts';

type Source={
  auth:Boundary['auth']; open(role:Login):Promise<Client>;
  host:Parameters<typeof reviewIntent>[0]; snapshot:Parameters<typeof reviewIntent>[2];
};
function need(ok:unknown):asserts ok{ if(!ok) throw Error('Test acquisition unavailable'); }

export function testOffRepository(s:Supervisor,source:Source){
  const {plan,current,fingerprint}=heldPlan(s), r=plan.review;
  const {auth,host,open}=source, snapshot=structuredClone(source.snapshot), {input}=snapshot;
  need(same(input.scope,{site:r.site,stage:'test',database:r.database,epoch:r.epoch,generation:r.generation-1}) &&
    input.inventory.length===0 && input.captures.length===1 && input.captures[0]?.id==='forms' &&
    input.captures[0]?.sourcePin===r.sourcePin && input.captures[0]?.source.kind==='local' &&
    input.configuredGit.length===0 && snapshot.repositories.size===0);
  const connect=()=>testLogin(s,'off_writer',open);
  const boundary:Boundary={auth,connect,paired(){
    need(!s.signal.aborted);
    return {site:r.site,name:r.database,installation:r.installation,stage:'test',
      owner:r.owner,epoch:r.epoch,ready:true,publicKey:s.trusted};
  }};
  return {
    async prepare(){
      await current();
      const session=await auth.current();
      need(session?.actor===r.owner && await auth.site()===r.site);
      const result=await managementRoute({host,snapshot(site,stage){
        need(site===r.site && stage==='test');
        return snapshot;
      }},auth,'/api/plugin-off/test/intent',JSON.stringify(r.request));
      need(result.status==='recorded');
      const {ticket,message,request}=await reviewIntent(host,boundary,snapshot,r.request);
      const packages=request.review.packages;
      need(packages?.length===1 && packages[0]?.id===r.pin.id && packages[0].digest===r.pin.digest &&
        packages[0].publisher===r.pin.publisher && packages[0].version===r.pin.version &&
        packages[0].sourcePin===r.sourcePin && packages[0].action==='acquire-off');
      await current();
      let attempted=false;
      return {message:Buffer.from(message),async record(signature:string):Promise<StageOwner>{
        need(!attempted);
        attempted=true;
        await current();
        const receipt=await writeIntent(host,boundary,snapshot,ticket,signature);
        need(receipt.status==='recorded' && receipt.generation===r.generation);
        await current();
        const {nonce,issued}=ticket;
        const job=createHash('sha256').update(JSON.stringify(
          ['wiblet-test-intent/v1',r.installation,nonce,issued,r.request])).digest('hex');
        const scope:OwnerScope={stage:'test',database:r.database,epoch:r.epoch,job,fingerprint,expires:r.expires};
        async function ownerCurrent(id:string,fp:string){
          if(job!==id || fp!==fingerprint)return false;
          try{ await current(); return true; }catch{return false;}
        }
        return {binding:{host,connect,review:structuredClone(r),
          original:{...snapshot,...ticket,job,signature},ownerCurrent},
          connection:{signal:s.signal,current:async q=>same(scope,q) && ownerCurrent(q.job,q.fingerprint)},
          freshDecider:()=>testLogin(s,'off_decider',open)};
      }};
    },
  };
}
