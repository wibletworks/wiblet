// Shared read service for a reviewed Test resource. No route or tool is mounted.
import { createHash } from 'node:crypto';
import { defineOperation, type OperationHost } from './mcp/dispatch.ts';
import type { ResourceScope } from '../../../internal/operations/registration.mts';
import type { stageProvider } from '../../../internal/plugin/provider-stage.mts';

type Stage = Parameters<typeof stageProvider>;
type Review = {
  db: Stage[0]; scope: Stage[1]; providerDigest: string | null;
  current(resource: string): Promise<boolean>;
};
const operation = 'submission.notice';
const revision = createHash('sha256').update('core.provider.summary/v1/test/receipt-latest/1').digest('hex');
const counters = ['off','unavailable','waiting','claimed','sending','recorded','unknown','stopped'] as const;

export function summaryResource(scope: Stage[1], provider: string | null) {
  const {name,epoch,stage} = scope.source;
  if (!scope.site || !scope.installation || stage!=='test' || !name || !Number.isSafeInteger(epoch) || epoch<1 ||
      (provider!==null && !/^[a-f0-9]{64}$/.test(provider))) throw Error('Invalid summary scope');
  return [operation,name,epoch,provider ?? 'unassigned'].join('/');
}

export async function providerSummary({db,scope,providerDigest,current}: Review) {
  const {installation,site,source:{name,epoch}} = scope;
  const resource = summaryResource(scope,providerDigest);
  if (await current(resource)!==true) throw Error('Review required');
  const {rows} = await db.query(`WITH origin AS (
      SELECT p.single FROM notice_trial.policy p JOIN job_trial.binding b USING(stage,name,epoch)
        JOIN live.bridge l USING(stage,name) WHERE p.installation=$1 AND p.site=$2 AND p.stage='test'
        AND p.name=$3 AND p.epoch=$4 AND b.restored_from IS NULL AND current_database()='wiblet_test'
        FOR SHARE OF p,b,l
    ), latest AS (
      SELECT d.receipt,h.state FROM notice_trial.decisions d
        LEFT JOIN LATERAL (SELECT state FROM notice_trial.journal WHERE receipt=d.receipt
          ORDER BY revision DESC LIMIT 1) h ON true
      WHERE ($5::text IS NULL AND d.job IS NULL) OR ($5 IS NOT NULL AND d.job IS NOT NULL
        AND d.decision#>>'{provider,digest}'=$5 AND d.decision#>>'{notice,purpose}'=$6)
    ) SELECT state,count(receipt)::text AS total FROM origin LEFT JOIN latest ON true GROUP BY state`,
    [installation,site,name,epoch,providerDigest,operation]);
  if (!rows.length || await current(resource)!==true) throw Error('Summary unavailable');
  const counts = { off:0,unavailable:0,waiting:0,claimed:0,sending:0,recorded:0,unknown:0,stopped:0 };
  for (const {state,total} of rows) {
    if (state===null && total==='0' && rows.length===1) continue;
    const label = counters.find(x=>x===(state==='done'?'recorded':state));
    const n = Number(total);
    if (!label || (providerDigest===null)!==['off','unavailable'].includes(label) ||
      !Number.isSafeInteger(n) || n<1 || counts[label]) throw Error('Incomplete history');
    counts[label]=n;
  }
  return {stage:'test',operation,providerDigest,counts};
}

export function providerSummaryOperation({hold}: OperationHost<Review,true>) {
  function matches(tx: Review, scope: ResourceScope) {
    return scope.stage==='test' && scope.installation===tx.scope.installation && scope.site===tx.scope.site &&
      scope.destination===tx.scope.source.name && scope.source.kind==='core' && scope.source.revision===revision &&
      scope.resource===summaryResource(tx.scope,tx.providerDigest);
  }
  return defineOperation<Review,true,Awaited<ReturnType<typeof providerSummary>>>({
    binding:{id:'core.provider.summary',major:1,owner:'core',revision,kind:'read',target:'stage',
      purpose:'Count Test submission notices for the reviewed provider or unassigned receipts.',
      input:'empty-1',output:'notice-counts-1',errors:'summary-1',checks:['creator','ancestry','stage','provider'],
      preconditions:['reviewed-resource'],retry:'read',retention:'none',jobs:'none',preview:null,
      verify:'core.provider.summary',reverse:null,guide:'docs/plugins/provider-stage.md'},
    inputSchema:{type:'object',additionalProperties:false,properties:{}},
    hold:(principal,descriptor,target,use)=>hold(principal,descriptor,target,held=>use({
      ...held, allowed:async item=>matches(held.transaction,held.scope) && await held.allowed(item) &&
        await held.transaction.current(held.scope.resource)===true && matches(held.transaction,held.scope)
    })),
    decode:raw=>raw && typeof raw==='object' && !Array.isArray(raw) && !Object.keys(raw).length ? true : undefined,
    async run(tx,scope: ResourceScope) {
      if (!matches(tx,scope)) throw Error('Wrong resource');
      return providerSummary(tx);
    },
    project:({stage,operation,providerDigest,counts})=>({stage,operation,providerDigest,counts}),
  });
}
