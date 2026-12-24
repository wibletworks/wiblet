import { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import type { Pool, PoolClient } from 'pg';
import { draftGateway, type Json } from '../../../internal/persistence/gateway.ts';
import { adminPool, draftsHost, draftsPool, setUp } from '../src/database.ts';
import { compose, localState, startDatabase } from '../src/local.ts';

// A site's structure in the real database, asked with the server's limited login. The people here are only names.
const state = await localState(fileURLToPath(new URL('../../../.wiblet-local/test/', import.meta.url)));
export const database = { ...state.database, database: `structure_${process.pid}_${Date.now()}` };
export let admin: Pool, pool: Pool;
before(async () => {
  startDatabase(state);
  const root = adminPool(state.database);
  await root.query(`CREATE DATABASE ${database.database}`); await root.end();
  await setUp(database, state.secret);
  admin = adminPool(database); pool = draftsPool(database);
});
after(async () => { await pool?.end(); await admin?.end(); compose(state, 'stop', 'db'); });

export const PROJECT = { label: 'Exhibition', titleField: 'title', fields: [
  { id: 'title', label: 'Title', type: 'text', display: 'title' }, { id: 'opens', label: 'Opens', type: 'date' },
  { id: 'cover', label: 'Cover image', type: 'image', options: [] }, { id: 'summary', label: 'Description', type: 'long-text' }] };
export const FIELDS = PROJECT.fields.map(f => f.id);
export const rows = async (sql: string, ...values: unknown[]) => (await admin.query({ text: sql, values, rowMode: 'array' })).rows as unknown[][];
export const one = async (sql: string, ...values: unknown[]) => (await rows(sql, ...values))[0]?.[0];
export const as = (who: string, site: string) => draftGateway(draftsHost(pool, async () => {}), who, site);
export const record = (site: string, project: object = PROJECT) => admin.query('SELECT record_project($1, $2::jsonb)', [site, JSON.stringify(project)]);
export async function exhibition(site: string, name: string, who: { [person: string]: string[] }) {
  await admin.query('SELECT create_draft($1, $2, $3::text[])', [site, name, FIELDS]);
  for (const [person, fields] of Object.entries(who)) await admin.query("INSERT INTO draft_grants SELECT $1, $2, $3, a, f FROM unnest('{read,save}'::text[]) a, unnest($4::text[]) f", [site, name, person, fields]);
}
export const body = async (site: string, name: string, who: string) => { const said = await as(who, site).read(name); assert.equal(said.status, 'ok'); return (said as Extract<typeof said, { status: 'ok' }>).draft; };
export const save = async (site: string, name: string, who: string, operationId: string, change: { [field: string]: Json }) => {
  const now = await body(site, name, who);
  return as(who, site).save({ draftId: name, operationId, baseRevision: now.revision, body: { ...now.body, ...change } });
};

/** One change to the structure, as the server asks for it. */
export const change = async (site: string, who: string, operation: string, asked: object) => JSON.parse(await asServer('SELECT change_structure($1, $2, $3, $4::jsonb)', site, who, operation, JSON.stringify(asked))) as
  { status: string; collection: string; revision: number; field: string; issues?: { [part: string]: string } };
export const asServer = async (sql: string, ...values: unknown[]) => (await pool.query({ text: sql, values, rowMode: 'array' })).rows[0]?.[0];
export const ARTIST = { make: 'collection', label: 'Artist', plural: 'Artists', nameLabel: 'Name', seenBy: 'everyone', keptBy: 'creators' };
/** An artist with a name, or without. Gives its ID. */
export async function artist(site: string, who: string, name?: string, what = 'artist'): Promise<string> {
  const [how, id] = String(await asServer('SELECT create_once($1, $2, $3, $4)', site, who, `make-${name}-${Math.random()}`, what)).split(' ');
  assert.equal(how, 'new');
  if (name !== undefined) assert.equal((await save(site, id!, who, 'create', { name })).status, 'saved');
  return id!;
}
/** Runs this in a transaction of its own that stays open until `end`, so others have to wait for it. */
export async function holding(run: (client: PoolClient) => Promise<unknown>) {
  const client = await admin.connect();
  await client.query('BEGIN'); await run(client);
  return { client, end: async () => { await client.query('COMMIT'); client.release(); } };
}
/** Until someone is waiting for a lock here. */
export async function waiting(n = 1) {
  for (let i = 0; i < 200; i++) {
    if (await one("SELECT count(*)::int >= $1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'", n)) return;
    await new Promise(done => setTimeout(done, 10));
  }
  throw new Error('nobody waited');
}
