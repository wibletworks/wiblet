// Disconnected transaction adapter. Neither a readiness check nor a request is a grant.
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { escapeIdentifier as quote, type Pool, type PoolClient } from 'pg';
import { operationEngine } from '../../../internal/plugin/operations.mts';
import type { Decision, Destination } from '../../../internal/plugin/operation-storage.mts';
import { STAGES, type Stage } from './folder.ts';

type Plan = ReturnType<ReturnType<typeof operationEngine>['plan']>;
type Context = Destination & { stage: Stage; layout: string };
export type OperationDecision = Decision & { projection?: readonly string[] };
type Review = (client: PoolClient) => Promise<OperationDecision>;
const lifetime = 90 * 86400000;
function check(value: unknown): asserts value {
  if (!value) throw Error('Plugin operation closed.');
}
function identifier(value: string) {
  check(/^[a-z][a-z0-9-]{0,62}$/.test(value));
  return quote(value);
}
function one(result: { rowCount: number | null }) { check(result.rowCount === 1); }

/** The owner of the transaction supplies a dedicated pool and separately approved inputs.
 * review must verify the prepared physical layout and fresh authenticated policy in this transaction.
 * The caller must never receive the binding or authority helpers. */
export function postgresOperations(destination: Context, key: Uint8Array,
    packages: Parameters<typeof operationEngine>[1], forms: Parameters<typeof operationEngine>[2]) {
  const scope = structuredClone(destination);
  const { database, stage, site, candidate, generation, schema, layout, pin } = scope;
  const engine = operationEngine(scope, packages, forms);
  check(STAGES.includes(stage) && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(database) &&
    /^sha256:[a-f0-9]{64}$/.test(candidate) && Number.isSafeInteger(generation) && generation > 0 &&
    /^[a-f0-9]{64}$/.test(layout) && schema === engine.schema && key.byteLength === 32);
  const secret = Uint8Array.from(key);
  const mac = (...items: unknown[]) => createHmac('sha256', secret).update(JSON.stringify(items)).digest('hex');
  const binding = mac('storage', site, stage, database, pin.publisher, pin.id, pin.version, pin.digest, schema, forms);
  const namespace = 'p_' + stage + '_' + createHash('sha256').update(database + ':' + pin.digest).digest('hex').slice(0, 40);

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

  async function physical(db: PoolClient, write: boolean, sql: string, values: unknown[]) {
    // Only the two derived Keeper roles can touch package rows. Never fall back to the connection role.
    const role = namespace + (write ? '_write' : '_read');
    await db.query('SET LOCAL ROLE ' + quote(role));
    one(await db.query(`SELECT oid FROM pg_roles WHERE rolname=current_user AND rolname=$1
      AND NOT (rolcanlogin OR rolsuper OR rolinherit OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)
      AND NOT EXISTS (SELECT FROM pg_auth_members WHERE member=pg_roles.oid OR roleid=pg_roles.oid)`, [role]));
    const result = await db.query(sql, values);
    await db.query('SET LOCAL ROLE NONE');
    return result;
  }

  async function page(db: PoolClient, table: string, p: Extract<Plan, { kind: 'page' }>, d: Decision) {
    check(d.kind === 'person');
    const refs = d.rows === 'all' ? null : [...d.rows];
    check(!refs || refs.length <= 10000);
    const links = await db.query(`SELECT number,ref,digest FROM plugin_ops.records
      WHERE plugin=$1 AND target=$2 AND ($3::uuid[] IS NULL OR ref=ANY($3::uuid[])) LIMIT 10001`,
      [pin.id, p.target, refs]);
    check(links.rows.length <= 10000);
    const byNumber = new Map(links.rows.map(row => [row.number as string, row]));
    const columns = p.columns.map(identifier).join(',');
    const data = await physical(db, false, `SELECT _number,_version,${columns} FROM ${table}
      WHERE _number=ANY($1::bigint[]) AND ($2::text IS NULL OR state=$2)
      ORDER BY _number LIMIT $3 OFFSET $4`, [[...byNumber.keys()], p.state ?? null, p.limit, p.offset]);
    const rows = data.rows.map(row => {
      const record = byNumber.get(row._number);
      const version = Number(row._version);
      check(record && Number.isSafeInteger(version) && version > 0);
      const values = Object.fromEntries(p.columns.map(column => {
        const value = row[column];
        if (p.types[column] === p.target + '?') return [column, byNumber.get(value)?.ref ?? null];
        if (p.types[column] === 'answers') {
          check(Array.isArray(value));
          return [column, value.filter(answer => d.answers?.some(a =>
            a.digest === record.digest && a.column === column && a.question === answer.id))];
        }
        return [column, value];
      }));
      return { ref: record.ref as string, version, values };
    });
    const reply = { result: 'page' as const, rows };
    check(Buffer.byteLength(JSON.stringify(reply)) <= 256 * 1024);
    return reply;
  }

  async function insert(db: PoolClient, table: string, p: Extract<Plan, { kind: 'add' }>, now: number) {
    const size = await db.query('SELECT count(*) AS total FROM plugin_ops.records WHERE plugin=$1 AND target=$2',
      [pin.id, p.target]);
    check(Number(size.rows[0].total) < 10000);
    const comparison = mac('match', binding, p.identity);
    const prior = await db.query(`SELECT number FROM plugin_ops.records
      WHERE plugin=$1 AND target=$2 AND comparison=$3 AND created>$4 ORDER BY number LIMIT 1`,
      [pin.id, p.target, comparison, now - p.same.days * 86400000]);
    if (prior.rows.length) p.cells[p.same.as] = prior.rows[0].number;
    const entries = Object.entries(p.cells);
    const columns = entries.map(([name]) => identifier(name)).join(',');
    const slots = entries.map((_, i) => '$' + (i + 1)).join(',');
    const saved = await physical(db, true, `INSERT INTO ${table} (${columns}) VALUES (${slots}) RETURNING _number`,
      entries.map(([, value]) => Array.isArray(value) ? JSON.stringify(value) : value));
    one(saved);
    one(await db.query(`INSERT INTO plugin_ops.records(plugin,target,number,ref,digest,operation,initial,comparison,created)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [pin.id, p.target, saved.rows[0]._number, randomUUID(), p.digest, p.operation, p.initial, comparison, now]));
  }

  async function change(db: PoolClient, table: string, p: Extract<Plan, { kind: 'change' }>) {
    const found = await db.query('SELECT number FROM plugin_ops.records WHERE plugin=$1 AND target=$2 AND ref=$3 FOR UPDATE',
      [pin.id, p.target, p.ref]);
    one(found);
    const args = [found.rows[0].number, p.version];
    if (p.patch) {
      const [column, value] = p.patch;
      const condition = column === 'state' ? ' AND state<>$3' : '';
      one(await physical(db, true, `UPDATE ${table} SET ${identifier(column)}=$3,_version=_version+1
        WHERE _number=$1 AND _version=$2${condition}`, [...args, value]));
    } else {
      one(await physical(db, true, `DELETE FROM ${table} WHERE _number=$1 AND _version=$2`, args));
      one(await db.query('DELETE FROM plugin_ops.records WHERE plugin=$1 AND target=$2 AND ref=$3',
        [pin.id, p.target, p.ref]));
    }
  }

  async function run(db: PoolClient, d: OperationDecision, request: string, now: number) {
    const p = engine.plan(d, request);
    if (p.kind === 'page') check(isDeepStrictEqual(d.projection, p.columns));
    const table = quote(namespace) + '.' + identifier(p.target);
    await db.query('DELETE FROM plugin_ops.attempts WHERE plugin=$1 AND issued<=$2', [pin.id, now - lifetime]);
    if (p.kind === 'page') return page(db, table, p, d);
    const issued = d.issued;
    check(typeof issued === 'number' && Number.isSafeInteger(issued) && issued <= now && issued > now - lifetime);
    if (d.kind === 'person') check(p.attempt === JSON.stringify([d.actor, d.changeKey]));
    const token = mac('attempt', binding, p.attempt);
    const proof = mac('request', binding, request);
    const result = p.kind === 'add' ? 'added' as const : 'changed' as const;
    const prior = await db.query('SELECT proof,issued,result,receipt FROM plugin_ops.attempts WHERE plugin=$1 AND token=$2',
      [pin.id, token]);
    if (prior.rows.length) {
      const old = prior.rows[0];
      check(old.proof === proof && Number(old.issued) === issued && old.result === result);
      return { result, receipt: old.receipt as string };
    }
    const receipt = randomUUID();
    one(await db.query(`INSERT INTO plugin_ops.attempts(plugin,token,proof,issued,receipt,result)
      SELECT $1,$2,$3,$4,$5,$6 WHERE (SELECT count(*) FROM plugin_ops.attempts WHERE plugin=$1)<10000`,
      [pin.id, token, proof, issued, receipt, result]));
    if (p.kind === 'add') await insert(db, table, p, now);
    else await change(db, table, p);
    return { result, receipt };
  }

  async function invoke(pool: Pick<Pool, 'connect'>, review: Review, request: string) {
    let db: PoolClient | undefined, committing = false, discard = false;
    try {
      db = await pool.connect();
      await db.query('BEGIN ISOLATION LEVEL READ COMMITTED');
      await db.query("SET LOCAL search_path=pg_catalog,pg_temp");
      await db.query("SET LOCAL lock_timeout='4s'");
      await db.query("SET LOCAL statement_timeout='5s'");
      const decision = structuredClone(await review(db));
      const grant = authority(decision);
      const now = await lock(db, grant);
      const reply = await run(db, decision, request, now);
      check(isDeepStrictEqual(decision, await review(db)));
      const end = await lock(db, grant);
      check(end >= now && (reply.result === 'page' || decision.issued! > end - lifetime));
      one(await db.query('UPDATE plugin_ops.current_release SET high_water=$2 WHERE plugin=$1', [pin.id, end]));
      committing = true;
      check((await db.query('COMMIT')).command === 'COMMIT');
      return reply;
    } catch {
      discard = committing;
      if (db) {
        try { await db.query('ROLLBACK'); }
        catch { discard = true; }
      }
      return { result: committing ? 'unknown' : 'refused' } as const;
    } finally { db?.release(discard); }
  }
  return { invoke, binding, authority, namespace };
}
