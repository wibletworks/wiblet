// `wiblet_test` in the throwaway test service, with the Bridge's tables, the queue and its two logins. Never a real installation.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Client, Pool } from 'pg';
import { adminPool, draftsHost } from '../src/database.ts';
import { compose, localState, startDatabase } from '../src/local.ts';
import { openStage } from './stage.mts';

export const sql = (path: string) => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
const LOGINS = ['attention_importer', 'attention_desk', 'attention_authority'];

export async function queueDatabase() {
  const state = await localState(fileURLToPath(new URL('../../../.wiblet-local/test/', import.meta.url)));
  const password = randomBytes(24).toString('hex'), pools: Pool[] = [];
  const at = (user: string, secret = password) => ({ host: '127.0.0.1', port: state.database.port, database: 'wiblet_test', user, password: secret });
  let db: Client | undefined;
  async function root(run: (pool: Pool) => Promise<unknown>) {
    const pool = adminPool(state.database);
    try { await run(pool); } finally { await pool.end(); }
  }
  // Roles belong to the whole service, so an interrupted run may have left them.
  const clear = () => root(async pool => {
    await pool.query('DROP DATABASE IF EXISTS wiblet_test WITH (FORCE)');
    for (const role of [...LOGINS, 'attention_trial_reader']) await pool.query('DROP ROLE IF EXISTS ' + role);
  });
  async function stop() {
    await Promise.all(pools.map(pool => pool.ended ? undefined : pool.end()));
    await db?.end();
    await clear();
    compose(state, 'stop', 'db');
  }
  /** Every value as PostgreSQL's own text, as the queue expects. */
  function login(user: string) {
    const pool = new Pool({ ...at(user), max: 5, types: { getTypeParser: () => (value: unknown) => value } as never,
      options: '-c search_path=attention -c statement_timeout=8s' });
    pool.on('error', () => {});
    pools.push(pool);
    return { pool, host: draftsHost(pool, async () => {}) };
  }
  startDatabase(state);
  await clear();
  try {
    await root(async pool => { await pool.query('CREATE DATABASE wiblet_test'); await pool.query('REVOKE ALL ON DATABASE wiblet_test FROM PUBLIC'); });
    db = new Client(at('postgres', state.database.adminPassword));
    db.on('error', () => {}); // A check that puts an older copy back ends every connection.
    await db.connect();
    const stage = await openStage(db);
    await db.query('BEGIN; CREATE SCHEMA attention; SET LOCAL search_path=attention');
    await db.query(sql('attention/queue.sql'));
    await db.query('SET LOCAL search_path=pg_catalog,pg_temp');
    await db.query(sql('attention-host/roles.sql'));
    await db.query(sql('attention-host/authority.sql'));
    await db.query('COMMIT');
    for (const role of LOGINS) await db.query(`GRANT CONNECT ON DATABASE wiblet_test TO ${role}; ALTER ROLE ${role} LOGIN PASSWORD '${password}'`);
    return { db, stage, at, password, login, importer: login('attention_importer'), desk: login('attention_desk'), authority: login('attention_authority'), stop };
  } catch (error) { await stop(); throw error; }
}
