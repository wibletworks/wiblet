// Private host writer for a provisioned single-stage database. No transport or approval issuance.
import { createHash, createPublicKey } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { prepareOff } from './off-transaction.mts';
import type { Host, Inputs, Repository } from './acquisition.mts';

export type Client = {
  query(sql: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[]; rowCount: number | null; command: string }>;
  release(discard?: boolean): void;
};
type Target = Inputs['scope'];
type Context = {
  connect(): Promise<Client>;
  // Optional host admission for a signed job created inside this transaction.
  reserve?(client: Client): Promise<void>;
  confirm?(client: Client, spent: boolean): Promise<void>;
  // Must check a current authenticated human and lock the revocation fence on this same client.
  owner(client: Client, scope: Target, job: string): Promise<string | undefined>;
};
export type Attempt = {
  input: Inputs; repositories: ReadonlyMap<string, Repository>; job: string; request: string; signature: string;
};
function check(value: unknown): asserts value {
  if (!value) throw Error('Inactive acquisition unavailable.');
}
const clock = 'floor(extract(epoch from clock_timestamp()))::bigint';
const authority = `SELECT s.owner_id,s.owner_spki,s.generation,s.source_pins,j.issued,j.expires,j.state,
  ${clock} AS seconds FROM plugin_off.stage s JOIN plugin_off.job j ON j.epoch=s.epoch AND j.owner_id=s.owner_id
  WHERE s.singleton AND s.active AND s.db_name=current_database() AND s.site=$1 AND s.stage=$2
  AND s.database_id=$3 AND s.epoch=$4 AND j.generation=$5 AND j.job=$6 AND j.request=$7
  FOR UPDATE OF s,j`;

export async function persistOff(host: Host, context: Context, attempt: Attempt) {
  // Trusted host supplies stationary captures. Do not accept request bodies here.
  const { input, repositories, job, request, signature } = attempt;
  const scope = structuredClone(input.scope);
  const { site, stage, database, epoch, generation } = scope;
  check(typeof signature === 'string' && /^[a-f0-9]{128}$/.test(signature) &&
    typeof job === 'string' && /^[a-zA-Z0-9_-]{16,128}$/.test(job) &&
    typeof request === 'string' && /^[a-f0-9]{64}$/.test(request));
  const keys = [site, stage, database, epoch, generation, job, request];
  const db = await context.connect().catch(() => { throw Error('Inactive acquisition unavailable.'); });
  let committing = false, discard = false;
  try {
    await db.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    await db.query("SET LOCAL search_path = pg_catalog");
    await db.query("SET LOCAL lock_timeout = '3s'");
    await db.query("SET LOCAL statement_timeout = '15s'");
    await db.query("SET LOCAL synchronous_commit = on");
    if (context.reserve) await context.reserve(db);
    const lock = async () => {
      const row = (await db.query(authority, keys)).rows[0];
      check(row && typeof row.owner_id === 'string' && row.owner_id === await context.owner(db, scope, job));
      return row;
    };
    const row = await lock();
    check(Buffer.isBuffer(row.owner_spki));
    const proof = createHash('sha256').update(row.owner_spki).update(signature).digest('hex');
    if (row.state === 'spent') {
      const match = await db.query(`SELECT 1 FROM plugin_off.receipt WHERE job=$1 AND request=$2 AND proof=$3
        AND generation=$4`, [job, request, proof, generation + 1]);
      check(match.rowCount === 1 && Number(row.generation) > generation);
    } else {
      check(row.state === 'pending-owner' && Number(row.generation) === generation && isDeepStrictEqual(scope, input.scope));
      const records = await db.query('SELECT record FROM plugin_off.package ORDER BY id,version LIMIT 4097');
      check(records.rows.length <= 4096);
      const inventory = records.rows.map(item => item.record) as Inputs['inventory'];
      const owner = { id: row.owner_id as string, current: true as const,
        publicKey: createPublicKey({ key: row.owner_spki as Buffer, format: 'der', type: 'spki' }) };
      const pending = { id: job, request, state: 'pending-owner' as const,
        issued: Number(row.issued), expires: Number(row.expires) };
      const write = prepareOff(host, { input: { ...input, scope, inventory }, repositories, job: pending,
        owner, now: () => Number(row.seconds) }, signature);
      const pins = row.source_pins as Record<string,string>;
      for (const { id, sourcePin } of input.captures) {
        check(Object.hasOwn(pins, id) && pins[id] === sourcePin);
      }
      for (const { record, files } of write.additions) {
        const data = Object.fromEntries([...files].map(([path, bytes]) => [path, bytes.toString('base64')]));
        const inserted = await db.query('INSERT INTO plugin_off.package(job,record,files) VALUES ($1,$2,$3)',
          [job, record, data]);
        check(inserted.rowCount === 1);
      }
      const final = await lock();
      check(isDeepStrictEqual({ ...row, seconds: final.seconds }, final) && Number(final.seconds) >= pending.issued);
      check((await db.query(`INSERT INTO plugin_off.receipt(job,request,proof,generation,packages)
        VALUES ($1,$2,$3,$4,$5)`, [job, request, proof, write.nextGeneration, write.additions.length])).rowCount === 1);
      check((await db.query(`UPDATE plugin_off.stage SET generation=generation+1
        WHERE singleton AND active AND generation=$1`, [generation])).rowCount === 1);
      check((await db.query(`UPDATE plugin_off.job SET state='spent' WHERE job=$1 AND state='pending-owner'
        AND issued <= ${clock} AND expires > ${clock}`, [job])).rowCount === 1);
    }
    if (context.confirm) await context.confirm(db, row.state === 'spent');
    committing = true;
    const result = await db.query('COMMIT');
    check(result.command === 'COMMIT');
    return { status: 'recorded' as const, generation: generation + 1 };
  } catch {
    discard = true;
    if (!committing) await db.query('ROLLBACK').catch(() => {});
    throw Error(committing ? 'Inactive acquisition outcome unknown.' : 'Inactive acquisition unavailable.');
  } finally {
    try { db.release(discard); } catch {
      throw Error(committing ? 'Inactive acquisition outcome unknown.' : 'Inactive acquisition unavailable.');
    }
  }
}
