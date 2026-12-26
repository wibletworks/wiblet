import {installedReleases,type TestReleasePorts} from './installed-releases.ts';
import {installedNotices,type NoticePorts} from './test-notice-host.ts';
// Trusted supervisor entry point. The authority ports are never deserialized.
import {privateTestIssuer} from './mcp/owner-enrolment.ts';
import {registeredIssuer} from './mcp/generation.ts';
import type {Registration} from './mcp/registered-client.ts';
import {installedHttps} from './mcp/installed-https.ts';
import {prepareInstalled} from './installed-management.ts';
import {installedTestForms,type TestFormsInstallation} from './forms-stage.ts';
import {detachedPages,reviewTestRelease,type TestRelease} from './seo/test-release.ts';
import {supervised,openTestStage} from '../../bridge/src/test-runtime.ts';
import type {ServerSettings} from './serve.ts';

type Start=ReturnType<typeof prepareInstalled>;
type Stage=Awaited<ReturnType<typeof openTestStage>>;
type Forms=NonNullable<ServerSettings['testForms']>;
type Readers=Pick<Forms,'reader'|'agent'>;
type Source={
  supervisor:Parameters<typeof openTestStage>[0];
  exchange:Parameters<typeof openTestStage>[1];
  keeper:Parameters<Stage['supervise']>[0];
  selected:TestFormsInstallation['selected'];
  readers:Readers;
  notices?:NoticePorts;
  releases?:TestReleasePorts;
  issuer?:Registration;
  ownerConnections?:true;
  seo?:{release:TestRelease;browser:Parameters<typeof detachedPages>[0]};
};

export async function installedTestRuntime(installation:Parameters<Start>[0],source:Source){
  const {supervisor,exchange,keeper,selected,readers,seo}=source;
  const {review}=supervisor.plan;
  const id=installation.installationId;
  if(!id||id!==review.installation||keeper.signal.aborted||supervisor.signal.aborted||
     (seo&&(seo.release.installation!==id||seo.release.site!==review.site)))
    throw Error('Wrong Test installation');
  if(source.releases && installation.publishing)throw Error('Ambiguous Test publishing');
  const start=prepareInstalled({port:0,listen:'127.0.0.1'});
  const stage=await openTestStage(supervisor,exchange);
  const controller=new AbortController();
  const signal=AbortSignal.any([stage.signal,keeper.signal,controller.signal]);
  const check=async()=>signal.throwIfAborted();
  const host={...stage.supervise(keeper),signal};
  const base={scope:stage.scope,store:stage.store,host,selected};
  const forms=installedTestForms(base);
  const {reader,agent}=readers;
  const notices=source.notices && installedNotices(supervisor,source.notices,exchange.managementStore,exchange.folder,signal);
  let release:ReturnType<typeof installedReleases>|undefined;
  try{release=source.releases && installedReleases(stage.scope,source.releases,signal);}
  catch(error){controller.abort();stage.close();throw error;}
  const testForms:Forms={...base,...(release?{stageOperations:release.stageOperations}:{}),...(notices?{email:notices.email}:{}),...(source.ownerConnections===true&&source.issuer?
    {connections:{client:Object.freeze({...source.issuer}),signal}}:{}),...(agent?{agent}:{}),...(reader?{reader:{
    ...(reader.holdExport?{async holdExport(value,subject,query,use){
      const ok=await forms.registry.withCurrent(value,subject.site,subject.stage,async()=>{
        signal.throwIfAborted();
        if(!reader.holdExport)throw Error('Test export unavailable');
        await reader.holdExport(value,subject,query,(page,grant,current,audit)=>
          use(page,{...grant,withdrawn:AbortSignal.any([grant.withdrawn,signal])},current,audit));
        signal.throwIfAborted();
        return true;
      });
      if(!ok)throw Error('Test release unavailable');
    }}:{}),
    async hold(value,subject,query,use){
      const ok=await forms.registry.withCurrent(value,subject.site,subject.stage,async()=>{
        signal.throwIfAborted();
        await reader.hold(value,subject,query,(data,grant,current,audit)=>
          use(data,{...grant,withdrawn:AbortSignal.any([grant.withdrawn,signal])},current,audit));
        signal.throwIfAborted();
        return true;
      });
      if(!ok)throw Error('Test release unavailable');
    },
  }}:{})};
  let remote:Awaited<ReturnType<typeof installedHttps>>|undefined;
  let parser:Awaited<ReturnType<typeof detachedPages>>|undefined;
  let live:Awaited<ReturnType<Stage['startVisitor']>>|undefined;
  let management:Awaited<ReturnType<Start>>|undefined;
  let stopping:Promise<void>|undefined;
  async function shutdown(){
    signal.removeEventListener('abort',lost);
    controller.abort();
    stage.close();
    await Promise.all([management?.stop(),live?.stop(),parser?.close(),remote?.close()]);
  }
  function stop(){return stopping??=shutdown();}
  function lost(){void stop().catch(()=>{});}
  try{
    if(seo)parser=await detachedPages(seo.browser,signal);
    const ports={testForms,signal,...(seo&&parser?{seo:reviewTestRelease(seo.release,parser.parse,signal)}:{})};
    if(source.issuer)remote=await installedHttps(installation.database,installation.secret,stage.scope.site,
      privateTestIssuer(registeredIssuer({installation:id,workspace:'main',site:stage.scope.site,stage:'test'},source.issuer),{registry:forms.registry,signal}),{installation:id,stageOperations:release?.stageOperations,forms:{store:stage.store,registry:forms.registry,agent},
        ...(ports.seo?{seo:ports.seo}:{})},signal);
    management=await supervised(signal,()=>start(release?{...installation,publishing:release.publishing}:installation,ports),check);
    signal.addEventListener('abort',lost,{once:true});
    signal.throwIfAborted();
    let claimed=false;
    return {origin:management.origin,stop,signal,...(remote?{handleHttps:remote.handle}:{}),
      // Retain public evidence only after the switch and genuine visitor witness.
      async resumeEvidence(){
        signal.throwIfAborted();
        const chosen=structuredClone(await host.current());
        if(!chosen || !('stamp' in chosen) || !chosen.stamp.active)throw Error('Active Test required');
        const {withPackageLease}=await import('../../../internal/plugin/stage-host.mts');
        return withPackageLease(host,chosen.stamp,async()=>structuredClone({
          plan:supervisor.plan,anchor:await host.anchor(),stamp:chosen.stamp
        }));
      },
      // No implicit package changes. Each action still requires the exact
      // independently held decision. Intake precedes any visitor evidence.
      record:forms.record,intake:forms.intake,provider:forms.provider,
      ...(notices?{reviewNotice:notices.review,recordNotice:notices.record}:{}),
      async startVisitor(link:string,visitors:string,intake:Parameters<Stage['startVisitor']>[2]){
        signal.throwIfAborted();
        if(claimed)throw Error('Test visitor already started');
        claimed=true;
        if(intake.noticeTurn || intake.noticeIn)throw Error('Unexpected notice host');
        live=await stage.startVisitor(link,visitors,notices?{...intake,...notices.visitor}:intake,signal);
        if(signal.aborted){await live.stop();signal.throwIfAborted();}
        return live.look;
      }};
  }catch(error){await stop();throw error;}
}
