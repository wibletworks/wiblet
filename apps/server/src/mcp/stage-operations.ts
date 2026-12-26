// Installed by the trusted dispatcher only. No endpoint, identity or database in tool input.
import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import type { Binding } from '../../../../internal/operations/catalogue.mts';
import { withInputSchema } from '../../../../internal/operations/catalogue.mts';
import { resourceInventory } from '../../../../internal/operations/registration.mts';
import type { Host, Value } from '../../../../internal/persistence/gateway.ts';
import type { Bridges, Standing } from '../bridge.ts';
import type { Publishing, releases } from '../releases/gateway.ts';
import { askReleases, RELEASES } from '../releases/http.ts';
import { defineOperation, type AuthenticatedPrincipal, type OperationHost } from './dispatch.ts';

type Stage = 'test' | 'production';
type Gateway = ReturnType<typeof releases>;
type Schema = Parameters<typeof defineOperation>[0]['inputSchema'];
type Json = Schema['properties'][string];
type Input = Record<string,unknown>;
type Bridge = { status(): Promise<Standing>; recover(): Promise<Standing> };
export type StageLease = {
  principal: AuthenticatedPrincipal;
  destination: Stage;
  // One stage only. Never construct a human session from a sponsor ID.
  gateway?: Gateway;
  bridge?: Bridge;
};
export type StageHost = OperationHost<StageLease,Input>;

// Bind only within the host's held application transaction. No cross-stage fallback.
export async function releaseService(database: Host, principal: AuthenticatedPrincipal, name: string, publishing: Publishing) {
  if (publishing.destination !== principal.stage) throw Error('Stage mismatch');
  const { releases } = await import('../releases/gateway.ts');
  return releases(database,{actor:principal.agent,name},principal.site,[publishing]);
}

// The human operator commands use these same functions. Checking status may pair a peer.
export async function bridgeService(pool: Pool, bridges: Bridges, principal: AuthenticatedPrincipal): Promise<Bridge> {
  const { stage, installation } = principal;
  if ((stage !== 'test' && stage !== 'production') || !installation || installation !== bridges.installation || !bridges.sockets[stage] ||
      Object.values(bridges.sockets).filter(socket=>socket===bridges.sockets[stage]).length!==1)
    throw Error('Bridge unavailable');
  const binding={...bridges,sockets:{[stage]:bridges.sockets[stage]!}};
  const { standing, goOnFrom } = await import('../bridge.ts');
  return {
    status: async () => (await standing(pool,binding,stage)).now,
    recover: () => goOnFrom(pool,binding,stage),
  };
}

const id = {type:'string',minLength:1,maxLength:200};
const generation = {type:'integer',minimum:0};
const change = {type:'object',additionalProperties:false,required:['recordId','fieldId','value'],
  properties:{recordId:id,fieldId:id,value:{},replaces:id,away:{const:true}}};
const base = {operationId:id,expectedGeneration:generation};
const prepare = {...base,note:{type:'string',maxLength:5000},removes:{type:'array',maxItems:10000,items:id}};
const intent = {...base,candidateId:id,digest:id,policyVersion:id};
const routes = {
  destinations: ['read','List the authorized destination and current release rights.',{}],
  compare: ['compare','Compare current drafts with the serving release.',{recordId:id},['recordId']],
  history: ['read','Read serving generation and earlier releases.',{}],
  waiting: ['read','List reviewable copies for this destination.',{}],
  candidate: ['read','Inspect a frozen copy, approval, policy, blockers and activation.',{candidateId:id}],
  page: ['read','Preview one stored page of a reviewed copy as inert HTML.',{candidateId:id,side:{enum:['before','after']},path:id}],
  'served-page': ['read','Read the stored page at the current serving pointer.',{path:id}],
  freeze: ['prepare','Freeze the exact selected changes for review.',{...prepare,changes:{type:'array',maxItems:10000,items:change},design:id},['design','removes']],
  restore: ['prepare','Prepare a rollback copy for review. This does not switch delivery.',{...prepare,releaseId:id,part:{enum:['all','design']}}],
  approve: ['approve','Approve this exact copy subject to current independent review policy.',intent],
  activate: ['activate','Publish the approved copy at this generation and policy.',intent],
  health: ['settings','Check the installed Bridge. May complete pairing.',{}],
  recover: ['recover','Accept the restored admin state after reviewing people and open forms. May invalidate pending keys.',{}],
} satisfies Record<string,[Binding['kind'],string,Schema['properties'],string[]?]>;
type Action = keyof typeof routes;
const bridgeAction = (a: Action) => a === 'health' || a === 'recover';
const operationId = (stage: Stage,a: Action) => 'core.'+stage+'.'+(bridgeAction(a)?'bridge':'release')+'.'+a.replace('-','_');

function definition(stage: Stage, action: Action) {
  const [kind,purpose,fields,optional=[]] = routes[action];
  const properties: Schema['properties'] = {destinationId:{const:stage},...fields};
  const inputSchema: Schema = {type:'object',additionalProperties:false,properties,
    required:Object.keys(properties).filter(k => !(optional as string[]).includes(k))};
  const id = operationId(stage,action);
  const revision = createHash('sha256').update(JSON.stringify([id,1,kind,inputSchema])).digest('hex');
  const binding = withInputSchema({
    owner:'core',id,major:1,revision,kind,target: 'candidateId' in fields ? 'candidate':'stage',
    purpose:stage+' — '+purpose,input:id+'.request',output:id+'.result',errors:'stage-refusal',
    checks:['creator-chain','stage','current-policy',bridgeAction(action)?'operator':'release-authority'],
    preconditions:['exact-destination'],retry:kind==='read'||kind==='compare'?'read':'reconcile',
    retention:'ordinary stage records',jobs:'none',preview:null,reverse:null,
    verify:operationId(stage,bridgeAction(action)?'health':action==='activate'?'history':kind==='read'||kind==='compare'?action:'candidate'),
    guide:'apps/server/src/mcp/stage-operations.md',
    ...(bridgeAction(action)?{additional:['credential-change'] as const}:{}),
  },inputSchema);
  return {action,binding,inputSchema};
}

function decode(schema: Schema, stage: Stage, raw: unknown): Input | undefined {
  if (!raw || typeof raw!=='object'||Array.isArray(raw)) return;
  const v=raw as Input;
  if (v.destinationId!==stage || !schema.required!.every(k=>Object.hasOwn(v,k)) ||
      Object.keys(v).some(k=>!Object.hasOwn(schema.properties,k))) return;
  for (const [key,x] of Object.entries(v)) {
    if (key==='expectedGeneration') { if (!Number.isSafeInteger(x)||Number(x)<0) return; }
    else if (key==='changes'||key==='removes') { if (!Array.isArray(x)||x.length>10000) return; }
    else if (typeof x!=='string'||x.length>(key==='note'?5000:200)||(!x&&key!=='note')||/[\0\p{Surrogate}]/u.test(x)) return;
  }
  if ('side' in v && v.side!=='before' && v.side!=='after') return;
  if ('part' in v && v.part!=='all' && v.part!=='design') return;
  if ('path' in v && !/^\/(?!\/)[^?#\\]*$/.test(String(v.path))) return;
  return v;
}

async function invoke(tx: StageLease, action: Action, v: Input): Promise<Json> {
  if (bridgeAction(action)) {
    const was = action==='recover' ? await tx.bridge!.recover() : await tx.bridge!.status();
    if (was.stage!==tx.destination || !Number.isSafeInteger(was.policy) || was.policy<0 ||
        !['ready','new','away','lost','absent','unpaired','stranger','older'].includes(was.is)) throw Error('Unknown Bridge state');
    // goOnFrom returns the previous state. Never label this a verified recovery.
    return {stage:was.stage,policy:was.policy,state:was.is,observation:action==='recover'?'before':'current'};
  }
  const {destinationId,...rest}=v;
  const body=['destinations','candidate','page'].includes(action)?rest:v;
  const result=await askReleases(tx.gateway!,RELEASES+action,body);
  if (!result || typeof result==='string') return {status:result??'invalid'};
  if (action==='destinations' && (!Array.isArray(result.answer) ||
      result.answer.some(d=>d.id!==destinationId))) throw Error('Unexpected stage');
  if (action==='candidate' || action==='compare') {
    const reply=result.answer as {status?:string;candidate?:{destination?:{id:string};id:string};destination?:{id:string}}|null;
    if (action==='candidate' && reply?.status==='ok' &&
        (reply.candidate?.destination?.id!==destinationId || reply.candidate?.id!==v.candidateId))
      throw Error('Unexpected candidate');
    if (action==='compare' && reply && reply.destination?.id!==destinationId) throw Error('Unexpected comparison');
  }
  // Only the same public DTOs that leave the release HTTP boundary. No visit tickets.
  return JSON.parse(JSON.stringify(result.answer));
}

export function stageOperations(stage: Stage, host: StageHost, includeBridge=false) {
  if (stage!=='test' && stage!=='production') throw Error('Explicit release stage required');
  const specs=(Object.keys(routes) as Action[]).filter(a=>includeBridge||!bridgeAction(a)).map(a=>definition(stage,a));
  const inventory=resourceInventory(specs.map(s=>s.binding));
  const modules=specs.map(({action,binding,inputSchema})=>defineOperation<StageLease,Input,Json>({
    binding,inputSchema,decode:raw=>decode(inputSchema,stage,raw),
    hold(p,d,target,use) {
      if (p.stage!==stage) throw Error('Wrong stage');
      return host.hold(p,d,structuredClone(target),h=>use({...h,allowed:async op=>{
        const tx=h.transaction,q=tx.principal;
        return tx.destination===stage && h.scope.destination===stage && h.scope.source.kind==='core' &&
          h.scope.source.revision===d.revision && q.stage===stage && q.site===p.site && q.installation===p.installation &&
          q.workspace===p.workspace && q.agent===p.agent && q.sponsor===p.sponsor && q.client===p.client &&
          q.grant===p.grant && !!(bridgeAction(action)?tx.bridge:tx.gateway) && await h.allowed(op);
      }}));
    },
    run:(tx,_scope,v)=>invoke(tx,action,v),project:out=>out,
  }));
  return {inventory,modules};
}

// The installed owner dispatcher has already resolved the issuer. Keep that same
// transaction and chain through discovery, the application effect and projection.
export type InstalledStage = {
  bridge: boolean;
  holdFor(value: Value, inventory: ReturnType<typeof resourceInventory>): StageHost;
};
export function installedTestStage(database:Host, setting: InstalledStage,
    current:(value:Value,p:AuthenticatedPrincipal)=>Promise<boolean>) {
  const registered = stageOperations('test',{
    hold(p,d,target,use){
      return database.transact(async value=>{
        if (!await current(value,p)) throw Error('No current grant');
        return setting.holdFor(value,registered.inventory).hold(p,d,target,h=>use({...h,
          allowed:async op=>await h.allowed(op) && await current(value,p)}));
      });
    },
  },setting.bridge);
  return registered;
}
