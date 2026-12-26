import { noticeLinkIn } from '../../../internal/plugin/provider-journal.mts';
import { testFormsPin } from '../../../internal/bridge/forms-pin.ts';
import { storeFormsReceiptIn, type FormsLease } from './forms-receipt.ts';
import { createHmac, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { PoolClient } from 'pg';
import { operationEngine } from '../../../internal/plugin/operations.mts';
import type { Access, Scope } from '../../../internal/plugin/operations.mts';
import { bindOperation, type Bound, type BoundOperation } from './plugin-operation-scope.ts';


import type { Act } from './acts.ts';
import { STAGES, type Stage } from './folder.ts';

type Plan = ReturnType<ReturnType<typeof operationEngine>['plan']>;
type Destination = Scope & { database:string; schema:string; candidate:string; generation:number };
type Decision = Access & Destination & {
  issued?:number; changeKey?:string; answers?:readonly { digest:string; column:string; question:string }[];
};
type Context = Destination & { stage: Stage; layout: string };
export type OperationDecision = Decision & { projection?: readonly string[] };
type Review = (client: PoolClient) => Promise<OperationDecision>;
type Winning = {
  attempt: Parameters<Act['run']>[1]; taken: Parameters<Act['run']>[2]; receipt: FormsLease;
};
const lifetime = 90 * 86400000;
function check(value: unknown): asserts value {
  if (!value) throw Error('Plugin operation closed.');
}
function one(result: { rowCount: number | null }) { check(result.rowCount === 1); }

/** The owner of the transaction supplies a dedicated pool and separately approved inputs.
 * review must verify the prepared physical layout and fresh authenticated policy in this transaction.
 * The caller must never receive the binding or authority helpers. */
export function postgresOperations(destination: Context, key: Uint8Array,
    packages: Parameters<typeof operationEngine>[1], forms: Parameters<typeof operationEngine>[2]) {
  const scope = structuredClone(destination);
  const { database, stage, site, candidate, generation, schema, layout, pin } = scope;
  check(stage==='test' && testFormsPin(pin) && pin.version==='1.1.1');
  const engine = operationEngine(scope, packages, forms);

  check(STAGES.includes(stage) && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(database) &&
    /^sha256:[a-f0-9]{64}$/.test(candidate) && Number.isSafeInteger(generation) && generation > 0 &&
    /^[a-f0-9]{64}$/.test(layout) && schema === engine.schema && key.byteLength === 32);
  const secret = Uint8Array.from(key);
  const mac = (...items: unknown[]) => createHmac('sha256', secret).update(JSON.stringify(items)).digest('hex');
  const binding = mac('storage', site, stage, database, pin.publisher, pin.id, pin.version, pin.digest, schema, forms);

  function authority(d: OperationDecision) {
    check(d.enabled === true && d.database === database && d.stage === stage && d.site === site &&
      d.schema === schema && d.generation === generation && d.candidate === candidate &&
      d.pin.id === pin.id && d.pin.publisher === pin.publisher && d.pin.version === pin.version && d.pin.digest === pin.digest);
    const subject = d.kind === 'visitor' ? ['visitor', d.digest] :
      ['person', d.actor, d.table, d.rights, d.columns, d.view, d.rows === 'all' ? 'all' : [...d.rows].sort(), d.answers ?? [], d.projection ?? []];
    return mac('grant', binding, generation, candidate, layout, d.operation, subject);
  }

  async function lock(db: PoolClient, grant: string) {
    // All operations for one package serialize. Revocation and publication update these same rows.
    const result = await db.query(`SELECT floor(extract(epoch FROM clock_timestamp())*1000)::bigint AS now_ms,
        r.high_water FROM plugin_ops.current_release r
      JOIN live.bridge b ON b.name=r.database_id AND b.stage=r.stage
      JOIN plugin_control.prepared p ON p.plugin=r.plugin AND p.layout=r.layout
      JOIN plugin_ops.grants g ON g.plugin=r.plugin AND g.generation=r.generation
      WHERE r.plugin=$1 AND r.site=$2 AND r.stage=$3 AND r.database_id=$4 AND r.generation=$5
        AND r.candidate=$6 AND r.package=$7 AND r.schema_digest=$8 AND r.layout=$9 AND r.binding=$10
        AND g.authority=$11 AND g.enabled AND r.enabled AND g.expires>clock_timestamp()
        AND current_database()=$12
      FOR UPDATE OF r FOR SHARE OF g,b,p`,
      [pin.id, site, stage, database, generation, candidate, pin.digest, schema, layout, binding, grant, 'wiblet_' + stage]);
    one(result);
    const now = Number(result.rows[0].now_ms);
    check(Number.isSafeInteger(now) && now >= Number(result.rows[0].high_water));
    return now;
  }

  async function insert(db: PoolClient, p: Extract<Plan, { kind: 'add' }>, now: number, lease: Bound) {
    const size = await db.query('SELECT count(*) AS total FROM plugin_ops.records WHERE plugin=$1 AND target=$2',
      [pin.id, p.target]);
    check(Number(size.rows[0].total) < 10000);
    const comparison = mac('match', binding, p.identity);
    const prior = await db.query(`SELECT number FROM plugin_ops.records
      WHERE plugin=$1 AND target=$2 AND comparison=$3 AND created>$4 ORDER BY number LIMIT 1`,
      [pin.id, p.target, comparison, now - p.same.days * 86400000]);
    const match = prior.rows.length ? { column:p.same.as, days:p.same.days, prior:prior.rows[0].number,
      comparison, cutoff:now - p.same.days * 86400000 } : undefined;
    const [row] = await lease.execute(db,{ kind: 'add', target: p.target, cells: p.cells }, undefined, match);
    check(row && typeof row._number === 'string');
    const ref = randomUUID();
    one(await db.query(`INSERT INTO plugin_ops.records(plugin,target,number,ref,digest,operation,initial,comparison,created)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [pin.id, p.target, row._number, ref, p.digest, p.operation, p.initial, comparison, now]));
    return { ref, number: row._number };
  }

  async function run(db: PoolClient, d: OperationDecision, request: string, now: number, winning: Winning, lease: Bound) {
    const p = engine.plan(d, request);
    check(p.kind === 'add' && p.target === 'enquiry' && d.kind === 'visitor' &&
      d.operation === 'forms.send' && d.trapped === winning.taken.rush && stage === 'test' &&
      pin.version === '1.1.1' && testFormsPin(pin) && engine.consumesNotice);
    const issued = d.issued;
    check(typeof issued === 'number' && Number.isSafeInteger(issued) && issued <= now && issued > now - lifetime);
    const token = mac('attempt', binding, p.attempt);
    const proof = mac('request', binding, request);
    const result = 'added' as const;
    const receipt = winning.taken.receipt;
    one(await db.query(`INSERT INTO plugin_ops.attempts(plugin,token,proof,issued,receipt,result)
      SELECT $1,$2,$3,$4,$5,$6 WHERE (SELECT count(*) FROM plugin_ops.attempts WHERE plugin=$1)<10000`,
      [pin.id, token, proof, issued, receipt, result]));
    const held = winning.receipt;
    check(held.scope.site === site && held.scope.source.name === database &&
      held.scope.source.stage === stage && held.activation === generation && held.policy === lease.policy &&
      held.release === candidate && held.digest === d.digest && held.form === p.form);
    const saved = await storeFormsReceiptIn(db,winning.attempt,winning.taken,
      { kind:'add',target:'enquiry',cells:p.cells },{ ...held,insertIn:client => insert(client,p,now,lease) });
    const { ref, status } = saved;
    check(saved.receipt === receipt && (held.notification !== null || status === 'off'));
    const {job, noticeGeneration} = await noticeLinkIn(db,saved);
    one(await db.query(`INSERT INTO plugin_ops.journal(receipt,visitor_receipt,plugin,binding,generation,candidate,
      authority,actor,operation,ref,previous_version,notice,job,notice_generation)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [receipt, receipt, pin.id, binding, generation, candidate, authority(d),
        'visitor',d.operation,ref,null,status,job,noticeGeneration]));
    await lease.confirm(db,receipt,ref,status,job,pin);
    return { result, receipt };
  }

  async function inTransaction(db: PoolClient, review: Review, request: string, winning: Winning, lease: Bound) {
    const decision = structuredClone(await review(db));
    lease.authorise(decision, authority(decision), winning.attempt);
    const writer = await lease.verify(db);
    if (winning) {
      const { attempt, taken } = winning;
      check(decision.kind === 'visitor' && decision.key === attempt.key && decision.digest === attempt.digest &&
        taken.form === attempt.form && typeof taken.rush === 'boolean');
      // A previously committed row, including a receipt reload, can never enter admission.
      one(await db.query(`SELECT receipt FROM live.attempts WHERE form=$1 AND key=$2 AND receipt=$3
        AND act=$4 AND rush=$5 AND xmin=pg_current_xact_id()::xid FOR SHARE`,
        [attempt.form, attempt.key, taken.receipt, decision.operation, taken.rush]));
    }
    const grant = authority(decision);
    const now = await lock(db, grant);
    const reply = await run(db, decision, request, now, winning, lease);
    check(isDeepStrictEqual(decision, await review(db)));
    const end = await lock(db, grant);
    check(end >= now && (decision.issued! > end - lifetime));
    one(await db.query('UPDATE plugin_ops.current_release SET high_water=$2 WHERE plugin=$1', [pin.id, end]));
    await lease.verify(db, writer);
    return reply;
  }

  // Live already owns the winning transaction. No independent connection,
  // role fallback, duplicate row insertion or alternate replay mechanism.
  async function write(db: PoolClient, input: BoundOperation, review: Review,
      attempt: Winning['attempt'], taken: Winning['taken'], receipt: FormsLease) {
    check(input.epoch === receipt.scope.source.epoch);
    const lease = bindOperation(input,binding,layout);
    const request = JSON.stringify({ operation:'forms.send',
      input:{ form:attempt.form,digest:attempt.digest,fields:attempt.fields } });
    await inTransaction(db,review,request,{attempt,taken,receipt},lease);
    check(receipt.current() && !receipt.withdrawn.aborted && receipt.clock() < receipt.expires);
  }
  return { write };
}
