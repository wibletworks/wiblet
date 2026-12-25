import assert from 'node:assert/strict';
import type { PoolClient } from 'pg';

export function transactions(choice?: unknown,
    handle?: (sql: string, args: unknown[]) => unknown[] | undefined) {
  let committed: { sql: string; args: unknown[] }[] = [];
  async function inTurn<T>(body: (db: PoolClient) => Promise<T>) {
    const pending = [...committed];
    const db = {
      async query(sql: string, args: unknown[] = []) {
        const rows = (...data: unknown[]) => ({ rows: data, rowCount: data.length });
        const handled = handle?.(sql, args);
        if (handled) return rows(...handled);
        const inserted = (table: string) => pending.findLast(q => q.sql.startsWith('INSERT INTO ' + table))?.args;
        if (sql.startsWith('SELECT receipt, at')) {
          const record = pending.find(q => q.sql.startsWith('INSERT INTO live.attempts') && q.args[1] === args[1]);
          return record ? rows({ receipt: record.args[2], at: new Date(0), seal: record.args[3], sealed_by: record.args[4] }) : rows();
        }
        if (sql.startsWith('SELECT count')) return rows({ count: '0', total: '0' });
        if (sql.startsWith('SELECT receipt FROM live.attempts')) {
          assert.match(sql, /xmin=pg_current_xact_id/);
          assert.equal(inserted('live.attempts')![2], args[2]);
          return rows({ receipt: args[2] });
        }
        if (sql.includes('FOR UPDATE OF r')) return rows({ now_ms: String(Date.now()), high_water: '0' });
        if (sql.startsWith('SELECT proof') || sql.startsWith('SELECT number FROM')) return rows();
        if (sql.startsWith('SELECT p.generation')) return rows({ generation: '7', choice, external: true });
        if (sql.startsWith('SELECT restored_from')) return rows({ restored_from: null });
        if (sql.startsWith('SELECT n.status')) {
          const marker = inserted('notice_trial.decisions')!;
          assert.equal(marker[0], args[0]);
          return rows({ status: marker[1], job: marker[2], generation: (marker[3] as { generation?: number }).generation });
        }
        if (sql.startsWith('INSERT INTO')) pending.push({ sql, args });
        if (sql.startsWith('INSERT INTO live.attempts')) return rows({ at: new Date(0) });
        if (sql.includes('RETURNING _number')) return rows({ _number: '1' });
        return rows({});
      },
    };
    const result = await body(db as unknown as PoolClient);
    committed = pending;
    return result;
  }
  return { inTurn, reservation: () => committed.find(q => q.sql.startsWith('INSERT INTO notice_dispatch'))?.sql,
    all: (table: string) => committed.filter(q => q.sql.startsWith('INSERT INTO ' + table)).map(q => q.args) };
}
