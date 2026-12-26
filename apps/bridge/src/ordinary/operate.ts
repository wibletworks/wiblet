// One operation of a plugin that is on, by a person or an agent, on the plugin's own tables with its own login.
// The package supplies names. Every statement is written here, and every value is a parameter.
import { createHmac } from 'node:crypto';
import { escapeIdentifier as name, type PoolClient } from 'pg';
import type { Files, Pin } from '../../../../internal/plugin/ordinary.mts';
import { operationEngine } from '../../../../internal/plugin/operations.mts';

export type Right = 'read' | 'handle' | 'export' | 'delete';
/** Who asks, as the admin checked it just now. People and agents get the same check. */
export type Who = { actor: string; kind: 'person' | 'agent'; rights: Right[]; /** Whether this one may see and change personal columns. */ personal: boolean };
export type Answer = { result: 'changed' } | { result: 'page'; rows: { ref: string; version: number; values: Record<string, unknown> }[]; more: boolean };
const RIGHTS = ['read', 'handle', 'export', 'delete'];
/** One answer over the link takes a million bytes. */
const ROOM = 800_000;

function need(ok: unknown): asserts ok { if (!ok) throw new Error('Operation refused.'); }

/** Checks everything about the request that needs no database. */
export function planned(at: { site: string; pin: Pin; files: Files; allows: readonly string[] }, who: Who, request: string) {
  const { site, pin, files, allows } = at;
  need(typeof request === 'string' && request.length <= 200_000);
  const operation: unknown = JSON.parse(request)?.operation;
  need(typeof operation === 'string' && allows.includes(operation) && Object.keys(who).sort().join() === 'actor,kind,personal,rights' &&
    typeof who.actor === 'string' && who.actor.trim() && who.actor.length <= 128 && ['person', 'agent'].includes(who.kind) && typeof who.personal === 'boolean' &&
    Array.isArray(who.rights) && who.rights.every(right => RIGHTS.includes(right)));
  const data = JSON.parse(Buffer.from(files.get('plugin.json')!).toString()), op = data.operations[operation.slice(pin.id.length + 1)];
  need(op && op.do !== 'add');
  const table: string = op.of ?? op.in ?? op.from, { columns, personal } = data.tables[table];
  const seen = Object.keys(columns).filter(column => who.personal || !(personal.includes(column) || columns[column] === 'answers'));
  const plan = operationEngine({ site, stage: 'test', pin }, [new Map([...files].map(([path, bytes]) => [path, Buffer.from(bytes)]))], [])
    .plan({ kind: 'person', site, stage: 'test', pin, enabled: true, operation, actor: who.actor, rights: who.rights, table, rows: 'all', columns: seen, view: 'standard' }, request);
  need(plan.kind !== 'add');
  return { operation, plan };
}

/** In a transaction of the plugin's own login that `ordinary.hold` has let in. */
export async function operate(db: PoolClient, area: string, key: Uint8Array, revision: number, who: Who, request: string, { operation, plan }: ReturnType<typeof planned>): Promise<Answer> {
  const table = `${name(area)}.${name(plan.target)}`;
  if (plan.kind === 'page') {
    const { columns, types, offset, limit, state } = plan;
    // A link to another record is given as that record's reference, never as its number.
    const fields = columns.map(column => types[column] === plan.target + '?' ? `(SELECT l._ref FROM ${table} l WHERE l._number = r.${name(column)})` : `r.${name(column)}`);
    const got = await db.query({ rowMode: 'array', text: `SELECT r._ref, r._version::text, ${fields.join(', ')} FROM ${table} r WHERE $1::text IS NULL OR r.state = $1 ORDER BY r._number OFFSET $2 LIMIT $3`,
      values: [state ?? null, offset, limit + 1] });
    const rows: Extract<Answer, { result: 'page' }>['rows'] = []; let size = 0;
    for (const [ref, version, ...cells] of got.rows.slice(0, limit)) {
      const row = { ref, version: Number(version), values: Object.fromEntries(columns.map((column, i) => [column, cells[i] ?? null])) };
      size += Buffer.byteLength(JSON.stringify(JSON.stringify(row)));
      if (rows.length && size > ROOM) break;
      rows.push(row);
    }
    return { result: 'page', rows, more: got.rows.length > rows.length };
  }
  const { attempt, patch, ref, version } = plan;
  need(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(ref) && key.byteLength === 32);
  // With a key, so what was in a record can't be guessed from this after the record is gone.
  const proof = createHmac('sha256', key).update(JSON.stringify([area, attempt, request])).digest('hex');
  const first = await db.query(`INSERT INTO ${name(area)}._act (attempt, proof, actor, kind, operation, revision, ref) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (attempt) DO NOTHING`,
    [attempt, proof, who.actor, who.kind, operation, revision, ref]);
  if (!first.rowCount) {
    need((await db.query(`SELECT 1 FROM ${name(area)}._act WHERE attempt = $1 AND proof = $2`, [attempt, proof])).rowCount === 1);
    return { result: 'changed' };
  }
  const done = patch
    ? await db.query(`UPDATE ${table} SET ${name(patch[0])} = $3, _version = _version + 1 WHERE _ref = $1 AND _version = $2 AND ($4 OR state <> $3)`, [ref, version, patch[1], patch[0] !== 'state'])
    : await db.query(`DELETE FROM ${table} WHERE _ref = $1 AND _version = $2`, [ref, version]);
  need(done.rowCount === 1);
  return { result: 'changed' };
}
