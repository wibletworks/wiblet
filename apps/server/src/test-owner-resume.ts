// Private Keeper only. A spent OFF exchange is evidence, never a live plan.
import {createHash,createPublicKey,verify} from 'node:crypto';
import {isDeepStrictEqual as same} from 'node:util';
import {stat} from 'node:fs/promises';
import {join} from 'node:path';
import {selfFile,peerFile,reachFile} from '../../bridge/src/folder.ts';
import type {TestPlan} from '../../bridge/src/keeper-off.ts';
import {forms111,testFormsPin} from '../../../internal/bridge/forms-pin.ts';
import {reopenOff} from '../../../internal/plugin/store.mts';
import {withPackageLease,type Host} from '../../../internal/plugin/stage-host.mts';
import type {PackageStamp} from '../../../internal/plugin/stage-transition.mts';
import type {Registration} from './mcp/registered-client.ts';
import {localRegistration} from './test-owner-https.ts';
import {installedTestForms} from './forms-stage.ts';

type Retained={plan:TestPlan;anchor:Awaited<ReturnType<Host['anchor']>>;stamp:PackageStamp};
type Fresh={installation:string;site:string;stage:'test';management:string;actor:string;sessionHash:string;
  epoch:string;lease:string;spki:string;expires:number};
export type ResumePorts={
  keeper:Omit<Host,'disk'|'exchange'|'anchor'>; folder:string;peerFolder:string;managementStore:string;
  // Keeper holds the three independently measured systems and paired Test role.
  systems():Promise<TestPlan['systems']>;
};
const hash=(v:Buffer|string)=>createHash('sha256').update(v).digest('hex');
function need(ok:unknown):asserts ok{if(!ok)throw Error('Private Test resume unavailable');}

export function resumeReview(fresh:Fresh,input:Retained,client:Registration,deadline:number){
  const retained=structuredClone(input),{plan,anchor,stamp}=retained;
  const {review:r,systems:s}=plan,{pin:p}=r,active=stamp.active;
  const ids=[s.management,s.test,s.production];
  need(fresh.stage==='test'&&fresh.installation===r.installation&&fresh.site===r.site&&fresh.actor===r.owner&&
    fresh.management===s.management&&new Set(ids).size===3&&ids.every(id=>/^[1-9]\d{18}$/.test(id))&&
    fresh.spki!==r.ownerSpki&&fresh.spki!==r.admin&&fresh.spki!==r.bridge&&r.admin!==r.bridge&&
    deadline>Date.now()&&deadline<=fresh.expires&&fresh.expires<=Date.now()+600000&&
    testFormsPin(p)&&p.digest===forms111&&same(r.operations,['forms.read'])&&
    active&&same(active.pin,p)&&same(stamp.scope,{installation:r.installation,site:r.site,stage:'test',
      database:r.database,epoch:r.epoch,owner:r.owner,ownerSpki:r.ownerSpki,publisher:p.publisher,id:p.id})&&
    active.receipt.request===r.request&&active.receipt.sourcePin===r.sourcePin&&
    active.receipt.generation===r.generation&&anchor.inventory===r.generation&&
    active.release.generation>0&&/^[a-f0-9]{64}$/.test(active.release.bundle));
  // Historical comparison only. Never issue a Supervisor or change inspectionFingerprint's deadline.
  const fp=hash(JSON.stringify(['wiblet-owner-inspection/v1','test',r.installation,r.site,r.owner,r.database,
    r.epoch,r.generation,r.admin,r.bridge,r.ownerSpki,r.policy,r.sourcePin,r.request,p.id,p.publisher,p.version,
    p.digest,r.operations,r.expires]));
  need(anchor.fingerprint===fp);
  const original=Buffer.from(JSON.stringify(['wiblet-test-keeper/v1',...ids,fp]));
  const issuer=localRegistration(client);
  const message=Buffer.from(JSON.stringify(['wiblet-resume-test-mcp/v1',fresh,deadline,issuer,retained]));
  return {original,message,issuer,retained};
}

export function checkHistory(review:ReturnType<typeof resumeReview>,row:{
    lease:string;plan:Buffer;decision:string;proof:Buffer}){
  const {original,retained:{stamp}}=review;
  const key=createPublicKey({key:Buffer.from(stamp.scope.ownerSpki,'base64url'),type:'spki',format:'der'});
  const [tag,lease,digest,action,,d]=JSON.parse(row.decision);
  need(key.asymmetricKeyType==='ed25519'&&verify(null,original,key,row.plan)&&
    verify(null,Buffer.from(row.decision),key,row.proof)&&tag==='wiblet-owner-decision/v1'&&
    lease===row.lease&&digest===hash(original)&&action==='switch'&&d.action==='switch'&&
    d.revision+1===stamp.revision&&same(d.scope,stamp.scope)&&
    same({pin:d.pin,release:d.release,receipt:d.receipt},stamp.active));
}

export function resumeStage(review:ReturnType<typeof resumeReview>,ports:ResumePorts,signal:AbortSignal,
    current:()=>Promise<void>){
  const {keeper,folder,peerFolder,managementStore,systems}=ports;
  const {stamp,plan,anchor}=review.retained,r=plan.review,store=join(folder,'plugins');
  async function check(){
    signal.throwIfAborted();
    const a=selfFile.read(folder),b=peerFile.read(peerFolder),d=reachFile.read(folder);
    need(same(await systems(),plan.systems)&&a?.stage==='test'&&b?.stage==='test'&&
      a.key.public===r.bridge&&b.bridge===r.bridge&&a.admin===r.admin&&b.key.public===r.admin&&
      a.epoch===r.epoch&&b.epoch===r.epoch&&b.name===r.database&&d?.stage==='test'&&d.established&&
      d.name===r.database&&d.database==='wiblet_test'&&d.user==='wiblet_test_live');
    await current();
    signal.throwIfAborted();
  }
  const host:Host={signal,connect:()=>keeper.connect(),plan:()=>keeper.plan(),question:c=>keeper.question(c),
    ...(keeper.enquiry?{enquiry:(c:string)=>keeper.enquiry!(c)}:{}),
    async current(){await check();return keeper.current();},
    async anchor(){return {...anchor};},async exchange(){return false;},
    async disk(pin){
      need(same(pin,r.pin));
      const [a,b]=await Promise.all([stat(store),stat(managementStore)]);
      need((a.dev!==b.dev||a.ino!==b.ino)&&same(await reopenOff(store,pin),await reopenOff(managementStore,pin)));
      return {...pin,state:'off'};
    }};
  const {registry}=installedTestForms({store,scope:stamp.scope,host,async selected(){return structuredClone(stamp);}});
  return {registry,async verify(){await check();await withPackageLease(host,stamp,check);}};
}
