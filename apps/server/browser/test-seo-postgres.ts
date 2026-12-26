// Imported only by the allocated synthetic Test driver. No side effects on import.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import type {Pool} from 'pg';
import {sessionHost,PEOPLE_TURN} from '../src/database.ts';
import type {Session} from '../src/identity.ts';
import {releases} from '../src/releases/gateway.ts';
import {privateTestRegistration,type TestRegistration} from '../src/seo/postgres-test.ts';
import {releaseStagePolicy} from '../src/seo/approved-pages-store.ts';
import {detachedPages,reviewTestRelease} from '../src/seo/test-release.ts';
import {installedCall,type InstalledOperations} from '../src/mcp/installed-routes.ts';
import type {Candidate} from '../../admin/src/release-contracts.ts';

export type TestSeoAllocation={
  scope:'disposable-private-test';project:TestRegistration;pool:Pool;session:Session;
  browser:Parameters<typeof detachedPages>[0];agent:string;settings:InstalledOperations;
  // External reviewer acts via the normal independent review gateway. No synthetic approval here.
  reviewer:string;
  review(candidate:Readonly<Candidate>):Promise<void>;
};
export function independentReviewer(reviewer:string,owner:string,agent:string){
  assert.ok(typeof reviewer==='string'&&reviewer.trim().length>0&&reviewer!==owner&&reviewer!==agent,
    'An independent Test reviewer is required');
  return reviewer;
}
export async function verifyTestSeo(a:TestSeoAllocation){
  const {project,pool,session,browser,agent}=a;
  const {publishing,site,installation,signal}=project;
  const reviewer=independentReviewer(a.reviewer,session.actor,agent);
  assert.equal(a.scope,'disposable-private-test');
  assert.equal(a.settings.installation,installation);
  assert.equal(a.settings.drafts,pool);
  assert.equal(project.rules.length,1);
  const rule=structuredClone(project.rules[0]!);
  assert.equal(publishing.design.design.contract.id,'private-test-seo');
  assert.deepEqual([rule.draft,rule.path,rule.field,rule.column,rule.modeColumn,rule.addressColumn],
    ['home','/','description','summary','choice','address']);
  const provider=privateTestRegistration(project);
  const host=sessionHost(pool,session,PEOPLE_TURN);
  const guard=async()=>{
    signal.throwIfAborted();
    assert.equal(publishing.destination,'test');
    assert.deepEqual(await releaseStagePolicy(publishing.folder!),{id:'test',access:'private',search:false});
    await host.transact(async v=>{
      assert.ok(await project.current(v));
      assert.equal(await v("SELECT current_user='wiblet_drafts' AND installation.site()=$1 AND releases.owns($1,$2)",[site,session.actor]),'t');
      assert.equal(await v(`SELECT independent AND releases.may($1,'test',$2,'approve')
        FROM releases.policies WHERE site=$1 AND destination='test' ORDER BY version DESC LIMIT 1`,
        [site,reviewer]),'t','An active independent Test policy and approver are required');
      const origin=await v("SELECT url FROM releases.destinations WHERE site=$1 AND id='test' FOR SHARE",[site]);
      assert.match(origin??'',/^http:\/\/127\.0\.0\.1:[0-9]+$/);
      assert.equal(await v('SELECT draft FROM drafts.site_drafts WHERE site=$1 AND name=$2',[site,rule.draft]),rule.route);
    });
  };
  await guard();
  const gateway=releases(host,session,site,publishing);
  const parser=await detachedPages(browser,signal);
  try {
    const admin=provider.owner(pool,session,parser.parse);
    const settings={...a.settings,seo:reviewTestRelease(provider.runtime(browser).release,parser.parse,signal)};
    const call=(name:string,input:unknown)=>installedCall(settings,host,site,agent,name,input);
    const path=rule.path,destinationId='test';
    const snapshot=async()=>{
      await guard();
      const live=await publishing.delivery.live();
      assert.ok(live?.approved);
      const selection={site,installation,workspace:'main' as const,stage:'test' as const,destination:'test' as const,release:live.releaseId};
      const input={...selection,path};
      const pages=await admin.pages({...selection,limit:20,cursor:null});
      assert.equal(pages.status,'ok');assert.equal(pages.bundle,live.bundle);
      assert.equal(pages.listed,'private');
      const audit=await admin.audit(input);
      assert.equal(audit.status,'ok');
      assert.equal(audit.result.bundle,live.bundle);
      assert.deepEqual(await call('seo_release_opportunities_v1',input),{status:'ok',output:audit});
      const selector={...input,field:'description' as const};
      const draft=await admin.inspect(selector);
      assert.equal(draft.status,'ok');
      assert.deepEqual(await call('seo_metadata_inspect_v1',selector),{status:'ok',output:draft});
      return {live,selector,draft:draft.result,audit:audit.result};
    };
    type Snapshot=Awaited<ReturnType<typeof snapshot>>;
    const publish=async(before:Snapshot,mode:string,value:string|null)=>{
      await guard();
      const compared=await gateway.compare({destinationId});
      assert.ok(compared&&!compared.design&&!compared.blockers.length);
      assert.equal(compared.serving.releaseId,before.live.releaseId);
      const changes=compared.differences.map(d=>{
        assert.equal(d.recordId,rule.draft);
        assert.ok(!d.corrected&&!d.away&&[rule.column,rule.modeColumn].includes(d.fieldId));
        assert.equal(d.draft,d.fieldId===rule.column?value:mode);
        return {recordId:d.recordId,fieldId:d.fieldId,value:d.draft};
      });
      assert.ok(changes.length>0);
      const expectedGeneration=before.live.generation;
      const frozen=await gateway.freeze({destinationId,operationId:randomUUID(),expectedGeneration,
        changes,note:'Synthetic Test metadata review'});
      assert.equal(frozen.status,'frozen');
      const response=await gateway.candidate(frozen.candidateId);
      assert.equal(response.status,'ok');
      const c=response.candidate;
      assert.equal(c.destination.id,'test');assert.equal(c.base.releaseId,before.live.releaseId);
      assert.ok(!c.approval&&!c.blockers.length&&!c.removes?.length&&!c.leftOut.length);
      assert.equal(c.included.length,changes.length);
      for(const item of c.included)assert.ok(!item.differsFromDraft&&changes.some(d=>
        d.recordId===item.recordId&&d.fieldId===item.fieldId&&d.value===item.after));
      await a.review(structuredClone(c));
      await guard();
      const approved=await gateway.candidate(c.id);
      assert.equal(approved.status,'ok');
      assert.ok(approved.candidate.approval);
      assert.equal(approved.candidate.digest,c.digest);
      const approval=await host.transact(v=>v(`SELECT a.id::text FROM releases.approvals a
        JOIN releases.candidates c ON c.id=a.candidate AND c.digest=a.digest
        WHERE c.site=$1 AND c.destination='test' AND c.id=$2 AND c.digest=$3
        AND a.actor=$4 AND NOT(a.actor=ANY(c.contributors)) AND a.policy=$5::bigint
        AND a.id=(SELECT max(id) FROM releases.approvals WHERE candidate=c.id)`,
        [site,c.id,c.digest,reviewer,c.policyVersion.slice(1)]));
      assert.ok(approval,'The named independent reviewer must approve this exact Test candidate');
      const activated=await gateway.activate({candidateId:c.id,destinationId,digest:c.digest,
        policyVersion:c.policyVersion,expectedGeneration,operationId:randomUUID()});
      assert.equal(activated.status,'applied');
      const after=await snapshot();
      assert.equal(after.live.generation,expectedGeneration+1);
      assert.equal(after.live.approved?.candidateId,c.id);
      assert.equal(after.live.approved?.approval,approval);
      assert.notEqual((await admin.inspect(before.selector)).status,'ok');
      return after;
    };
    const before=await snapshot();
    assert.equal(before.draft.mode,'inherit');assert.equal(before.draft.value,null);
    assert.equal(before.audit.description,'Current exhibition');
    assert.deepEqual(before.audit.graph.incoming.paths,['/visit']);
    assert.deepEqual(before.audit.graph.outgoing.paths,['/visit']);
    const value='Private Test & metadata '+randomUUID();
    const change={...before.selector,operationId:randomUUID(),mode:'override' as const,value,expected:before.draft.revision};
    const saved=await admin.edit(change);
    assert.equal(saved.status,'ok');assert.notEqual(saved.result.revision,before.draft.revision);
    assert.deepEqual(await admin.edit(change),saved);
    assert.deepEqual(await call('seo_metadata_edit_v1',{...change,operationId:randomUUID()}),
      {status:'ok',output:{status:'conflict'}});
    assert.deepEqual((await snapshot()).audit,before.audit);
    const after=await publish(before,change.mode,value);
    assert.equal(after.audit.description,value);
    assert.equal(after.draft.revision,saved.result.revision);
    const undo={...after.selector,operationId:randomUUID(),mode:before.draft.mode,value:before.draft.value,expected:after.draft.revision};
    const answer=await call('seo_metadata_edit_v1',undo);
    const restored=await admin.inspect(after.selector);
    assert.equal(restored.status,'ok');assert.deepEqual(answer,{status:'ok',output:restored});
    assert.notEqual(restored.result.revision,after.draft.revision);
    assert.equal(restored.result.mode,before.draft.mode);assert.equal(restored.result.value,before.draft.value);
    const final=await publish(after,undo.mode,undo.value);
    assert.equal(final.audit.description,before.audit.description);
    assert.deepEqual(final.audit.graph,before.audit.graph);
    assert.deepEqual(final.audit.structured,before.audit.structured);
    return [before,after,final].map(s=>({release:s.live.releaseId,bundle:s.live.bundle,revision:s.draft.revision}));
  }finally{await parser.close();}
}
