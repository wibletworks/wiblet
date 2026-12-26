// Host-only binding for one Test operation. It cannot issue a lease or change database permissions.
import { isDeepStrictEqual } from 'node:util';
import type { PoolClient } from 'pg';
import type { Attempt } from '../../../internal/bridge/visit.ts';
import type { OperationDecision } from './plugin-operations.ts';

export type PhysicalPlan =
  | { kind: 'add'; target: string; cells: Record<string, unknown> }
  | { kind: 'page'; target: string; columns: readonly string[]; offset: number; limit: number; state?: string | undefined };
type Mapping = { ref: string; number: string; version: string };
type Grant = {
  site: string; stage: string; database: string; plugin: string; digest: string; layout: string;
  generation: number; candidate: string; operation: string; authority: string;
  columns: readonly string[]; numbers: readonly string[];
  metadata: { binding: string; policy: number };
};
export type DerivedMatch = { column:string; days:number; prior:string; comparison:string; cutoff:number };
export type BoundOperation = {
  // No fallback to a wider INSERT. A trusted host must verify the earlier record itself.
  matchedRows?: (db:PoolClient, plan:Extract<PhysicalPlan,{kind:'add'}>, match:DerivedMatch, plain:()=>Promise<Record<string, unknown>[]>)=>Promise<Record<string,unknown>[]>;
  login: string; grant: Grant; epoch: number;
  // Independent signed host input. Never derive the approval from the submitted request.
  approved: { kind: 'add'; attempt: Attempt } | { kind: 'page'; rows: readonly Mapping[] };
  // The stage owns the role hop and catalog checks. Both callbacks must use this exact client.
  fence: (db: PoolClient) => Promise<void>;
  rows: (db: PoolClient, plan: PhysicalPlan) => Promise<Record<string, unknown>[]>;
};
function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Scoped plugin operation closed.');
}
const positive = (n: unknown): n is string => typeof n === 'string' && /^[1-9][0-9]{0,18}$/.test(n)
  && BigInt(n) <= 9223372036854775807n;

export function bindOperation(input: BoundOperation, binding: string, layout: string) {
  const { login, fence, rows, matchedRows, epoch } = input;
  const { grant, approved } = structuredClone({ grant: input.grant, approved: input.approved });
  check(Number.isSafeInteger(epoch) && epoch > 0 && /^login_[a-f0-9]{44}$/.test(login) && grant.stage === 'test' && grant.layout === layout &&
    grant.metadata.binding === binding && Number.isSafeInteger(grant.metadata.policy) && grant.metadata.policy > 0);
  const refs = new Map<string, Mapping>();
  if (approved.kind === 'page') {
    check(approved.rows.length > 0 && approved.rows.length <= 1000 && approved.rows.length === grant.numbers.length);
    for (const row of approved.rows) {
      check(positive(row.number) && positive(row.version) && !refs.has(row.ref) && grant.numbers.includes(row.number));
      refs.set(row.ref, row);
    }
    check(new Set(approved.rows.map(row => row.number)).size === refs.size);
  } else check(!grant.numbers.length);

  function authorise(d: OperationDecision, authority: string, attempt?: Attempt) {
    check(grant.authority === authority && d.site === grant.site && d.stage === grant.stage &&
      d.database === grant.database && d.pin.id === grant.plugin && d.pin.digest === grant.digest &&
      d.generation === grant.generation && d.candidate === grant.candidate && d.operation === grant.operation);
    if (approved.kind === 'add') {
      check(d.kind === 'visitor' && d.key === approved.attempt.key && d.digest === approved.attempt.digest &&
        isDeepStrictEqual(attempt, approved.attempt));
    } else {
      check(!attempt && d.kind === 'person' && d.rows !== 'all' && d.rows.size === refs.size &&
        [...d.rows].every(ref => refs.has(ref)) && isDeepStrictEqual(d.projection, grant.columns));
    }
  }

  async function sampleWriter(db: PoolClient, expected?: string) {
    const result = await db.query(`SELECT pg_current_xact_id()::text AS writer FROM pg_catalog.pg_roles WHERE rolname=session_user
      AND current_user=session_user AND rolname=$1 AND current_database()='wiblet_test'
      AND rolcanlogin AND rolconnlimit=1 AND rolvaliduntil>clock_timestamp()
      AND NOT (rolsuper OR rolinherit OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)`, [login]);
    const writer = result.rows[0]?.writer;
    check(result.rowCount === 1 && typeof writer === 'string' && /^[1-9][0-9]{0,19}$/.test(writer) &&
      (expected === undefined || expected === writer));
    return writer;
  }
  async function verify(db: PoolClient, expected?: string) {
    const before = await sampleWriter(db, expected);
    await fence(db);
    return sampleWriter(db, before);
  }
  async function execute(db: PoolClient, plan: PhysicalPlan, links?: Map<string, { ref: string }>, match?:DerivedMatch) {
    check(plan.kind === approved.kind);
    if (plan.kind === 'page') {
      check(links && links.size === refs.size && isDeepStrictEqual(plan.columns, grant.columns));
      for (const [number, row] of links) check(refs.get(row.ref)?.number === number);
    } else {
      const keys = Object.keys(plan.cells);
      check(keys.length === grant.columns.length && keys.every(k => grant.columns.includes(k)));
    }
    const writer = await verify(db);
    let result:Record<string,unknown>[];
    if (match) {
      check(matchedRows && plan.kind==='add' && positive(match.prior) && !grant.columns.includes(match.column)
        && !Object.hasOwn(plan.cells,match.column));
      const original=structuredClone(plan);
      let used=false;
      result = await matchedRows(db,structuredClone(plan),structuredClone(match),async()=>{
        check(!used);
        used=true;
        return rows(db,original);
      });
    } else result = await rows(db, structuredClone(plan));
    await verify(db, writer);
    if (plan.kind === 'add') {
      check(result.length === 1 && positive(result[0]!._number) && Object.keys(result[0]!).length === 1);
    } else {
      check(result.length <= plan.limit);
      const seen = new Set<string>();
      for (const row of result) {
        const n = row._number;
        check(positive(n) && !seen.has(n));
        seen.add(n);
        const link = links!.get(n);
        check(link && refs.get(link.ref)?.version === row._version && positive(row._version) &&
          Object.keys(row).length === plan.columns.length + 2 && plan.columns.every(c => Object.hasOwn(row, c)) &&
          (plan.state === undefined || row.state === plan.state));
      }
    }
    return result;
  }
  // Only the freshly reserved receipt reaches these checks. An exact retry never needs a new job.
  async function confirm(db: PoolClient, receipt: string, ref: string, outcome: string, job: string | null,
      consumer: OperationDecision['pin']) {
    check(approved.kind === 'add');
    const { key, form, digest } = approved.attempt;
    const { plugin, operation, generation, candidate, authority, site, stage, database } = grant;
    const event = await db.query(`SELECT 1 AS linked FROM live.attempts v
      JOIN plugin_ops.attempts a ON a.receipt=v.receipt AND a.result='added'
      JOIN plugin_ops.journal j ON j.receipt=v.receipt AND j.visitor_receipt=v.receipt AND j.plugin=a.plugin
      JOIN plugin_ops.records r ON r.plugin=j.plugin AND r.ref=j.ref AND r.operation=j.operation
      WHERE v.receipt=$1 AND v.key=$2 AND v.form=$3 AND v.act=$4 AND j.operation=v.act
        AND j.plugin=$5 AND j.binding=$6 AND j.generation=$7 AND j.candidate=$8 AND j.authority=$9
        AND j.ref=$10 AND r.digest=$11 AND j.notice=$12 AND j.job IS NOT DISTINCT FROM $13::text
        AND j.actor='visitor' AND j.previous_version IS NULL AND j.writer=pg_current_xact_id()
        AND v.xmin=j.writer::xid AND a.xmin=v.xmin AND j.xmin=v.xmin AND r.xmin=v.xmin`,
    [receipt, key, form, operation, plugin, binding, generation, candidate, authority, ref, digest, outcome, job]);
    check(event.rowCount === 1);
    if (outcome !== 'queued') {
      check(job === null && (outcome === 'off' || outcome === 'unavailable'));
      return;
    }
    check(job);
    const ready = await db.query(`SELECT 1 AS ready FROM notice_trial.decisions n
      JOIN plugin_ops.journal j ON j.receipt=n.receipt AND j.job=n.job AND j.notice=n.status
      JOIN notice_trial.forms_received f ON f.receipt=n.receipt AND f.job=n.job AND f.ref=j.ref
        AND f.activation=j.generation AND f.release=j.candidate AND f.status=n.status
      JOIN notice_trial.evidence e ON e.receipt=n.receipt AND e.job=n.job AND e.writer=j.writer
      JOIN notice_trial.journal h ON h.receipt=n.receipt AND h.revision=1 AND h.state='waiting'
      JOIN job_trial.jobs q ON q.key=n.job AND q.kind='external' AND q.state='waiting'
      JOIN notice_trial.policy p ON p.installation=f.installation AND p.site=f.site
        AND (p.stage,p.name,p.epoch,p.generation)=(f.stage,f.name,f.epoch,f.registry_generation)
      JOIN job_trial.binding b ON b.name=p.name AND b.stage=p.stage AND b.epoch=p.epoch
      WHERE n.receipt=$1 AND n.job=$2 AND n.status='queued' AND b.restored_from IS NULL AND p.external
        AND p.site=$3 AND p.stage=$4 AND p.name=$5 AND p.epoch=$6 AND current_database()='wiblet_test'
        AND j.notice_generation=p.generation AND n.decision->'generation'=to_jsonb(p.generation)
        AND n.decision->'consumer'=$7::jsonb AND p.pins->'consumer'=$7::jsonb
        AND n.decision->'provider'=p.pins->'provider' AND e.proof->'decision'=n.decision
        AND f.policy=$8 AND f.form=$9 AND f.definition=$10 AND f.writer=j.writer
        AND q.revision=1 AND q.tries=0 AND q.scheduled=q.due
        AND n.xmin=pg_current_xact_id()::xid AND f.xmin=n.xmin AND q.xmin=n.xmin
        AND h.xmin=n.xmin AND e.xmin=n.xmin AND j.xmin=n.xmin
      FOR SHARE OF p,b`, [receipt, job, site, stage, database, epoch,
      { ...consumer, contract: 1 }, grant.metadata.policy, form, digest]);
    check(ready.rowCount === 1);
  }
  return { authorise, verify, execute, confirm, policy: grant.metadata.policy };
}
export type Bound = ReturnType<typeof bindOperation>;
