// Private Keeper ceremony. No management endpoint, token or signing key.
import {lstat,realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {isDeepStrictEqual as same} from 'node:util';
import {marked,readStage} from '../../../internal/publishing/access.ts';
import {canonical,sha256,readDelivery} from '../../../internal/publishing/delivery.ts';
import {isFrom} from '../../../internal/bridge/link.ts';
import type {Host,Value} from '../../../internal/persistence/gateway.ts';
import {TERMS,type Terms} from './releases/stages.ts';
import {heldPlan} from '../../bridge/src/keeper-off.ts';
import {restrictedVisitor} from '../../bridge/src/restricted-visitor.ts';
import {openTestStage} from '../../bridge/src/test-runtime.ts';
import {firstIntent,type FirstIntake,type Website} from '../../../internal/plugin/first-intake.mts';
import {provisionIntake,type Host as Keeper,type IntakeApproval} from '../../../internal/plugin/stage-host.mts';
import type {OffSupervisor} from './test-off-supervisor.ts';
export type TestReleaseSource=Readonly<{folder:string;builds:string;origin:string;digest:string}>;
type Custody={installation:string;site:string;stage:string;signal:AbortSignal;current():Promise<void>};
function requireTest(ok:unknown):asserts ok {if(!ok)throw Error('Private Test release unavailable');}

async function identity(path:string,directory:boolean){
  const stat=await lstat(path,{bigint:true});
  requireTest((directory?stat.isDirectory():stat.isFile()&&stat.nlink===1n) &&
    (stat.mode&0o022n)===0n && stat.uid===BigInt(process.getuid!()) && await realpath(path)===path);
  return [String(stat.dev),String(stat.ino)];
}

export async function testCustody(source:TestReleaseSource,lease:Custody){
  const {folder,builds,origin,digest}=source,{installation,site,stage,signal}=lease;
  const url=new URL(origin);
  requireTest(installation&&site&&stage==='test'&&/^[a-f0-9]{64}$/.test(digest)&&
    origin===url.origin&&url.protocol==='http:'&&url.hostname==='127.0.0.1'&&Number(url.port)>=1024&&
    folder!==builds&&!folder.startsWith(builds+'/')&&!builds.startsWith(folder+'/'));
  async function pin(){
    signal.throwIfAborted();
    await lease.current();
    const files=await Promise.all([identity(folder,true),identity(builds,true),
      identity(join(folder,'stage.json'),false),identity(join(folder,'has-stage'),false)]);
    const stage=await readStage(folder);
    requireTest(stage?.id==='test'&&stage.access==='private'&&!stage.search&&await marked(folder));
    signal.throwIfAborted();
    return sha256(canonical([installation,site,origin,digest,files,stage]));
  }
  const restrictions=await pin();
  async function current(){requireTest(await pin()===restrictions);}
  async function held(value:Value){
    await current();
    await value("SELECT set_config('lock_timeout','3s',true),set_config('wiblet.terms','access search after together needs fronts',true)",[]);
    requireTest(await value(`SELECT url FROM releases.destinations WHERE site=$1 AND id='test'
      AND installation.site()=$1 AND installation.version()->>'digest'=$2 FOR UPDATE`,[site,digest])===origin);
    const terms:Terms=JSON.parse(await value(TERMS,[site,'test'])??'null');
    requireTest(terms?.access==='private'&&terms.search===false&&terms.after==null&&
      (terms.fronts==null||Array.isArray(terms.fronts)&&!terms.fronts.length));
    signal.throwIfAborted();
  }
  function protect(host:Host):Host{
    return {transact:run=>host.transact(async value=>{
      await held(value);
      const answer=await run(value);
      await held(value);
      return answer;
    })};
  }
  return {held,current,protect,restrictions};
}

export type VerifiedPlan={socket:string;expires:number;leases:string;selectors:string[];signature:string};
type LivePlan=ReturnType<Keeper['plan']>;
type Approval=ReturnType<typeof heldPlan>['plan']['review'];
// Canonical paired-admin signature, distinct from the owner OFF signature.
// Keeper must independently hold the owner decision and verify the visitor.
export function verifyFormsPlan(review:Approval,plan:LivePlan,proof:VerifiedPlan){
  const {socket,expires,leases,selectors,signature}=proof;
  const {installation,epoch,admin,bridge,site,database,policy,pin}=review;
  const {release}=plan;
  const hash=(x:string)=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
  requireTest(plan.installation===installation&&plan.epoch===epoch&&plan.policy===policy&&policy>0&&
    release.stage==='test'&&release.database===database&&release.site===site&&same(release.pin,pin)&&
    Number.isSafeInteger(release.generation)&&release.generation>0&&/^sha256:[0-9a-f]{64}$/.test(release.candidate)&&
    [release.schema,release.layout,release.binding,leases].every(hash)&&socket.startsWith('/')&&
    Array.isArray(selectors)&&selectors.length>0&&selectors.length<=256&&selectors.every(hash)&&
    new Set(selectors).size===selectors.length&&Number.isSafeInteger(expires)&&expires>Date.now()+5000);
  const message=canonical(['forms-start-v1',{installation,socket,epoch,admin,bridge,release},
    {policy,expires,leases,selectors}]);
  requireTest(plan.message===message&&isFrom(admin,'ask',message,signature));
  return {generation:release.generation,bundle:sha256(message)};
}


type Stage=Awaited<ReturnType<typeof openTestStage>>;
export type IntakeSource={keeper:Parameters<Stage['supervise']>[0];website:TestReleaseSource;
  signed:VerifiedPlan;intake:IntakeApproval;form:FirstIntake['form'];operationKey:Uint8Array};

// Review and apply reopen the same physical pair independently. The owner
// signs just the open-submissions intent, with the initial release included.
export async function prepareIntake(off:OffSupervisor,exchange:Parameters<typeof openTestStage>[1],input:IntakeSource){
  const {supervisor}=off,approval=heldPlan(supervisor),review=approval.plan.review;
  const {site,installation,owner}=review;
  const {keeper}=input;
  const operationKey=Uint8Array.from(input.operationKey);
  let accepted:Website|undefined;
  const {website:source,intake,form,signed}=structuredClone({website:input.website,intake:input.intake,
    form:input.form,signed:input.signed});
  requireTest(owner===off.owner.session.actor&&signed.socket===off.socket&&review.ownerSpki!==review.admin&&
    review.ownerSpki!==review.bridge&&intake.expires<=Math.min(review.expires*1000,signed.expires-5000));
  requireTest(!Object.hasOwn(intake,'first'));
  const {ownerAdmission}=await import('./test-off-supervisor.ts');
  const database=ownerAdmission(off.owner,site).held;
  const signal=AbortSignal.any([keeper.signal,supervisor.signal]);
  const plan=structuredClone(keeper.plan());
  verifyFormsPlan(review,plan,signed);
  const lease={installation,site,stage:'test',signal,async current(){
    await approval.current();
    requireTest(same(plan,keeper.plan())&&Date.now()<intake.expires);
    verifyFormsPlan(review,plan,signed);
  }};
  const {held,protect}=await testCustody(source,lease);
  const delivery=readDelivery(source.folder);
  async function turn(proof?:{message:string;signature:string}):Promise<string>{
    const stage=await openTestStage(supervisor,exchange);
    try{
      const host=stage.supervise(keeper);
      requireTest(same(stage.scope,intake.decision.scope)&&same(intake.decision.receipt,exchange.receipt)&&
        same(intake.decision.pin,review.pin)&&(!proof||same(await host.current(),intake)));
      return await protect(database).transact(async value=>{
      requireTest(await value('SELECT installation.hold_private_test($1,$2)',[site,owner])==='t');
      const live=await delivery.live();
      requireTest(live&&live.generation>0&&live.approved);
      const a=live.approved;
      requireTest(await value(`SELECT a.bundle FROM releases.activations a
        JOIN releases.candidates c ON c.id=a.candidate AND a.site=c.site AND a.destination=c.destination AND c.bundle=a.bundle
        JOIN releases.approvals p ON p.candidate=c.id AND p.digest=c.digest
        WHERE a.site=$1 AND a.destination='test' AND a.generation=$2::bigint AND a.release=$3 AND a.actor=$4
          AND a.check_state='matched' AND a.operation=$5 AND c.id=$6 AND c.digest=$7 AND p.id=$8::bigint AND 'p'||p.policy::text=$9
          AND NOT EXISTS (SELECT FROM releases.activations WHERE site=$1 AND destination='test' AND generation>a.generation)`,
        [site,String(live.generation),live.releaseId,live.actor,live.operationId,a.candidateId,a.digest,a.approval,a.policy])===live.bundle);
      const manifest=await delivery.manifest(live.bundle);
      requireTest(manifest.format===1&&manifest.pages.length>0);
      await delivery.file(manifest.missing);
      for(const asset of manifest.media){
        if(asset.size===undefined)await delivery.file(asset.file);
        else await (await delivery.open(asset.file,asset.size)).close();
      }
      for(const page of manifest.pages)await delivery.file(page.file);

      const website:Website={source:source.digest,generation:live.generation,bundle:live.bundle,
        candidate:a.candidateId,digest:a.digest,approval:a.approval,policy:a.policy};
      const digest=(form==='question'?host.question(intake.candidate):host.enquiry?.(intake.candidate))?.digest;
      requireTest(digest);
      const {message}=firstIntent(intake,plan,await host.anchor(),website,form,digest,operationKey);
      if(proof){
        requireTest(message===reviewed);
        await provisionIntake(host,intake,{website,form,key:operationKey,...proof,async current(){
          await held(value);
          requireTest(!stage.signal.aborted&&same(await delivery.live(),live));
        }});
      }
      if(proof)accepted=structuredClone(website);
      return message;
      });
    }finally{stage.close();}
  }
  const reviewed=await turn();
  let spent=false;
  intake.first=sha256(reviewed);
  return {command:structuredClone(intake),details:reviewed,
    async writer(vault:Omit<Parameters<typeof restrictedVisitor>[1],'connect'>,
        ports:Pick<Parameters<typeof restrictedVisitor>[2],'project'|'revision'|'forms'|'reopenIn'>,
        prepared:Parameters<typeof restrictedVisitor>[2]['prepared'],stop:AbortSignal){
      requireTest(accepted&&spent&&!stop.aborted);
      await lease.current();
      const stage=await openTestStage(supervisor,exchange);
      try{
        stop.throwIfAborted();
        const host=stage.supervise(keeper);
        const {database,epoch,admin,bridge,policy}=review;
        const {generation,candidate}=plan.release;
        const {build,once}=intake;
        const visitor=await restrictedVisitor(supervisor,{connect:()=>off.vault.connect(),
          provisionScram:(db,login)=>vault.provisionScram(db,login),open:login=>vault.open(login)},
          {...ports,prepared,host,website:accepted,key:operationKey,form,binding:{stage:'test',
            installation,site,owner,database,epoch,admin,bridge,policy,generation,candidate,build,once}});
        stop.throwIfAborted();
        stop.addEventListener('abort',()=>stage.close(),{once:true});
        return visitor;
      }catch(error){stage.close();throw error;}
    },async record(){
    requireTest(!spent);
    spent=true;
    const {firstProof}=await import('./test-owner-signer.ts');
    await turn(firstProof(supervisor));
    return {status:'intake-open' as const,active:false as const};
  }};
}
