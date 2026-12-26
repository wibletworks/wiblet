import type { PoolClient } from 'pg';
import { adminPool, type DatabaseSettings } from './database.ts';
import { Stop } from './installation.ts';

// What someone is told about a site that comes in is what the database did, also where its answer got lost.

/** The database said nothing more, and can’t be asked now either. */
export class Unsure extends Stop {
  constructor() { super('The database stopped answering while the site was being stored, so Wiblet can’t tell whether it came in. Run the same command once more. It says so if it is in, and goes on if it isn’t.'); }
}

/** Whether the transaction with this number was stored. PostgreSQL keeps that, whatever happened to the line or to the program that asked. */
export async function wasStored(s: DatabaseSettings, number: string): Promise<boolean> {
  if (!/^\d{1,20}$/.test(number)) throw new Error('that is no number of a transaction');
  const until = Date.now() + 12_000; // One whose program is gone ends by itself after eight seconds, as database.ts has it.
  for (let left = 3; ;) {
    const admin = adminPool(s); let is: string | undefined;
    try { is = (await admin.query('SELECT pg_xact_status($1::xid8) AS is', [number])).rows[0].is; } catch (error) { if (!--left) throw error; } finally { await admin.end(); }
    if (is === 'committed' || is === 'aborted') return is === 'committed';
    if (Date.now() > until) throw new Error('it did not end');
    await new Promise(ok => setTimeout(ok, 1000)); // After a restart it can take a moment, too.
  }
}

/** Ends a transaction. If no answer comes, the database is asked what became of it. `storing` hears its number before that, for whoever has to ask if this program ends too. */
export async function finish(client: PoolClient, s: DatabaseSettings, storing?: (number: string) => void): Promise<void> {
  const { number } = (await client.query('SELECT pg_current_xact_id()::text AS number')).rows[0]; storing?.(number);
  let lost: unknown;
  try { if ((await client.query('COMMIT')).command !== 'COMMIT') throw new Error('it did not commit'); return; } catch (error) { lost = error; }
  let is: boolean; try { is = await wasStored(s, number); } catch { throw new Unsure(); }
  if (!is) throw lost;
}
