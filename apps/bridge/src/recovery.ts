import { Client } from 'pg';
import { STAGES, type Stage } from './folder.ts';

type Source = { stage: Stage; name: string; epoch: number };
type Position = Readonly<Source & { id: string }>;
type Address = { host: string; port: number; user: string; password: string; database: string };
const maximum = { rows: 10_000, bytes: 16 * 1024 * 1024, milliseconds: 15_000 };
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const validId = (value: unknown): value is string => typeof value === 'string' && uuid.test(value);

// Independently count the same snapshot, including an empty interval. Stop counting at overflow.
const full = 'SELECT FROM live.policy UNION ALL SELECT FROM live.attempts';
const delta = `SELECT FROM recovery.journal j
  WHERE NOT pg_visible_in_snapshot(j.writer, (SELECT taken FROM recovery.marks WHERE id = $3))`;

/** A provisional, in-memory read only. Nothing has reached the admin. Pass null explicitly for a full copy. */
export async function readInterval(address: Address, { stage, name, epoch }: Source, from: Position | null,
  tighter: Partial<typeof maximum> = {}) {
  const previous = from === null ? null : from?.id;
  if (!STAGES.includes(stage) || !validId(name) || !Number.isSafeInteger(epoch) || epoch < 1 ||
    (from !== null && (!validId(previous) || from.stage !== stage || from.name !== name || from.epoch !== epoch))) {
    throw new Error('Invalid recovery identity or previous mark');
  }
  const limits = { ...maximum, ...tighter };
  for (const key of Object.keys(maximum) as (keyof typeof maximum)[]) {
    if (!Number.isSafeInteger(limits[key]) || limits[key] <= 0 || limits[key] > maximum[key]) {
      throw new Error('Invalid recovery limit');
    }
  }
  const deadline = performance.now() + limits.milliseconds;
  const expired = new Error('Recovery read timed out');
  const checkTime = () => { if (performance.now() >= deadline) throw expired; };
  const { host, port, user, password, database } = address;
  const client = new Client({ host, port, user, password, database, connectionTimeoutMillis: limits.milliseconds,
    options: `-c statement_timeout=${limits.milliseconds} -c idle_in_transaction_session_timeout=${limits.milliseconds}` });
  client.on('error', () => {}); // The next query fails. Never return this connection to a pool.

  async function read() {
    await client.connect();
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    const start = await client.query('SELECT recovery.start_copy($1, $2, $3) AS mark', [stage, name, previous]);
    const mark: unknown = start.rows[0]?.mark;
    if (!validId(mark) || mark === previous || start.rowCount !== 1) throw new Error('Invalid recovery mark');
    const count = await client.query(`SELECT (SELECT count(*)::integer FROM (
      ${previous === null ? full : delta} LIMIT $2
    ) bounded) AS expected FROM recovery.marks
      WHERE id = $1 AND reader = pg_current_xact_id() AND taken::text = pg_current_snapshot()::text`,
    previous === null ? [mark, limits.rows + 1] : [mark, limits.rows + 1, previous]);
    const expected = count.rows[0]?.expected;
    if (!Number.isSafeInteger(expected) || expected < 0 || expected > limits.rows) throw new Error('Recovery row limit or snapshot mismatch');

    // Buffer the whole bounded interval privately so no partial result can escape.
    const records: string[][] = [];
    let bytes = 0, lastLine = 0n;
    for (;;) {
      checkTime();
      const page = await client.query<string[]>({ text: 'FETCH 16 FROM records', rowMode: 'array' });
      if (page.command !== 'FETCH' || page.rowCount !== page.rows.length || page.rows.length > 16) {
        throw new Error('Invalid recovery page');
      }
      if (!page.rows.length) break;
      for (const row of page.rows) {
        if (records.length >= expected || !row.every(field => typeof field === 'string')) throw new Error('Unexpected recovery row');
        if (previous === null) {
          if (row.length !== 2 || !['policy', 'attempts'].includes(row[0]!)) throw new Error('Unknown recovery table');
        } else {
          if (row.length !== 3 || !/^[1-9]\d{0,18}$/.test(row[0]!) || !/^[1-9]\d{0,19}$/.test(row[1]!) ||
            BigInt(row[0]!) <= lastLine) throw new Error('Invalid journal order');
          lastLine = BigInt(row[0]!);
        }
        const payload = row.at(-1)!;
        bytes += row.reduce((sum, field) => sum + Buffer.byteLength(field), 0);
        if (bytes > limits.bytes || Buffer.byteLength(payload) > 262144) throw new Error('Recovery byte limit');
        const object = JSON.parse(payload);
        if (!object || typeof object !== 'object' || Array.isArray(object)) throw new Error('Invalid recovery data');
        records.push(row); // Never reserialize JSON numbers through JavaScript.
      }
    }
    if (records.length !== expected) throw new Error('Incomplete recovery interval');
    checkTime();
    if ((await client.query('COMMIT')).command !== 'COMMIT') throw new Error('Recovery commit failed');
    checkTime();
    return { previous, mark: Object.freeze({ stage, name, epoch, id: mark }), records, bytes };
  }

  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([read(), new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(expired), limits.milliseconds);
    })]);
  } finally {
    clearTimeout(timer);
    // Disconnect rolls back an open transaction. A lost COMMIT reply may leave an unused mark.
    void client.end().catch(() => {});
  }
}
