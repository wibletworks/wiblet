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
export type BoundOperation = {
  login: string; grant: Grant;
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
  const { login, fence, rows } = input;
  const { grant, approved } = structuredClone({ grant: input.grant, approved: input.approved });
  check(/^login_[a-f0-9]{44}$/.test(login) && grant.stage === 'test' && grant.layout === layout &&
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

  async function verify(db: PoolClient) {
    const result = await db.query(`SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=session_user
      AND current_user=session_user AND rolname=$1 AND current_database()='wiblet_test'
      AND rolcanlogin AND rolconnlimit=1 AND rolvaliduntil>clock_timestamp()
      AND NOT (rolsuper OR rolinherit OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)`, [login]);
    check(result.rowCount === 1);
    await fence(db);
  }
  async function execute(db: PoolClient, plan: PhysicalPlan, links?: Map<string, { ref: string }>) {
    check(plan.kind === approved.kind);
    if (plan.kind === 'page') {
      check(links && links.size === refs.size && isDeepStrictEqual(plan.columns, grant.columns));
      for (const [number, row] of links) check(refs.get(row.ref)?.number === number);
    } else {
      const keys = Object.keys(plan.cells);
      check(keys.length === grant.columns.length && keys.every(k => grant.columns.includes(k)));
    }
    await verify(db);
    const result = await rows(db, structuredClone(plan));
    await verify(db);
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
  return { authorise, verify, execute, policy: grant.metadata.policy };
}
export type Bound = ReturnType<typeof bindOperation>;
