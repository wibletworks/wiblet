// How long discussions are kept, and how someone's words are taken out. Nothing here runs by itself, no address leads here,
// and there is no usual length: whoever keeps the installation says exactly what, sees how much that is, and then does it.
import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type { Route } from './field-threads.ts';

/** One stage of one site. Discussions of any other stay as they are. */
export type Where = Readonly<Pick<Route, 'installation' | 'site' | 'stage' | 'destination'>>;
export type Order =
  /** Whole discussions that are resolved, and whose last event is older than this moment. */
  | { remove: 'resolved'; before: string }
  /** What one person or agent wrote, in every discussion. That they wrote something, and when, stays. */
  | { remove: 'words'; actor: string };
/** `proof` stands for exactly these, and for this order. */
export interface Found { discussions: number; comments: number; proof: string }
export type Outcome = { status: 'done'; discussions: number; comments: number } | { status: 'changed' };

const EXACT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/, said = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
/** The order as SQL, or an error for anything that isn't plainly one. */
function chosen(where: Where, order: Order): { sql: string; values: string[] } {
  const { installation, site, stage, destination } = where, keys = Object.keys(order).sort().join();
  if (![installation, site, destination].every(said) || stage !== 'test' && stage !== 'production') throw new Error('Say which installation, site, stage and destination');
  const route = [installation, site, stage, destination];
  const here = `e.payload::jsonb #>> '{route,installation}' = $1 AND e.payload::jsonb #>> '{route,site}' = $2 AND e.payload::jsonb #>> '{route,stage}' = $3 AND e.payload::jsonb #>> '{route,destination}' = $4`;
  if (order.remove === 'resolved' && keys === 'before,remove') {
    const at = said(order.before) && EXACT.test(order.before) ? Date.parse(order.before) : NaN;
    if (Number.isNaN(at) || at > Date.now()) throw new Error('Say an exact moment that has passed, such as 2027-01-31T00:00:00Z');
    return { values: [...route, order.before], sql: `SELECT e.stream, e.version, e.payload::jsonb #> '{input,text}' IS NOT NULL AS comment FROM drafts.field_thread_events e WHERE e.stream IN (
      SELECT e.stream FROM drafts.field_thread_events e WHERE ${here} AND e.payload::jsonb ->> 'action' = 'resolve' AND e.recorded_at < $5::timestamptz
        AND NOT EXISTS (SELECT FROM drafts.field_thread_events later WHERE later.stream = e.stream AND later.version > e.version))` };
  }
  if (order.remove === 'words' && keys === 'actor,remove' && said(order.actor)) return { values: [...route, order.actor],
    sql: `SELECT e.stream, e.version, true AS comment FROM drafts.field_thread_events e WHERE ${here} AND e.payload::jsonb #>> '{owner,actor}' = $5 AND e.payload::jsonb #> '{input,text}' IS NOT NULL` };
  throw new Error('Say what to remove: resolved discussions before a moment, or the words of one actor');
}

/** For the migration owner only. The server's own login can neither change nor delete an event. */
export function threadRetention(admin: Pool, place: Where) {
  const where = Object.freeze({ ...place });
  async function look(client: PoolClient | Pool, order: Order): Promise<Found> {
    const { sql, values } = chosen(where, order);
    const { rows: [r] } = await client.query(`SELECT count(DISTINCT stream)::int AS discussions, (count(*) FILTER (WHERE comment))::int AS comments,
      coalesce(string_agg(stream || ':' || version, ',' ORDER BY stream, version), '') AS which FROM (${sql}) found`, values);
    return { discussions: r.discussions, comments: r.comments, proof: createHash('sha256').update(JSON.stringify(['thread-retention-v1', values, order.remove, r.which])).digest('hex') };
  }
  return Object.freeze({
    /** How much an order would remove now. Changes nothing. */
    preview: (order: Order) => look(admin, order),
    /** Removes exactly what a preview found, or nothing if that isn't the same any more. There is no way back but a backup. */
    async remove(order: Order, proof: string): Promise<Outcome> {
      const { sql, values } = chosen(where, order), client = await admin.connect();
      let broken: Error | undefined;
      try {
        await client.query("BEGIN; SET LOCAL lock_timeout = '5s'");
        // Whoever has read a discussion to add to it finishes first, and whoever comes later sees what is left. Nothing else is held
        // here, so nobody waits in a circle. Look only after the wait.
        await client.query('LOCK TABLE drafts.field_thread_events IN ACCESS EXCLUSIVE MODE');
        const { proof: now, ...found } = await look(client, order);
        if (now !== proof) { await client.query('ROLLBACK'); return { status: 'changed' }; }
        await client.query(order.remove === 'resolved'
          ? `DELETE FROM drafts.field_thread_events gone USING (${sql}) found WHERE gone.stream = found.stream AND gone.version = found.version`
          : `UPDATE drafts.field_thread_events gone SET payload = (gone.payload::jsonb #- '{input,text}')::text FROM (${sql}) found WHERE gone.stream = found.stream AND gone.version = found.version`, values);
        await client.query('COMMIT');
        return { status: 'done', ...found };
      } catch (error) {
        await client.query('ROLLBACK').catch(e => { broken = e; });
        throw error;
      } finally { client.release(broken); }
    },
  });
}
