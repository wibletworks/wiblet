// What the tests of secrets share: a live side that a parent can tell to use one, and everything that is kept anywhere, to look for a value in.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { holds } from '../../bridge/src/gate.ts';
import { sealingFile, STAGES, type Stage } from '../../bridge/src/folder.ts';
import { digestOf, type Connections, type Need } from '../../../internal/bridge/need.ts';
import { adminPool } from '../src/database.ts';
import type { BridgeWorld } from './bridge-kit.ts';

export const KEYED = '../../bridge/test/keyed.ts';
/** What Live gives back to code that asked it to use a secret, or the word it refused with. */
export type Used = { got?: any; refused?: string; says?: string };
export type Keyed = Awaited<ReturnType<typeof keyed>>;
/** One stage’s live side with the made-up service in reach, used as a plugin’s code will use it. */
export async function keyed(w: BridgeWorld, stage: Stage, env: Record<string, string> = {}) {
  const live = await w.live(stage, KEYED, env), waiting = new Map<number, (said: Used) => void>(); let asked = 0;
  live.child.on('message', ({ n, ...said }: any) => { waiting.get(n)?.(said); waiting.delete(n); });
  const use = (what: string, ...given: unknown[]) => new Promise<Used>(ok => { waiting.set(++asked, ok); live.child.send({ n: asked, what, given }); });
  return { ...live, use, get: (address: string, plugin = 'mail', name = 'key', more: object = {}) => use('request', plugin, name, { method: 'GET', address, ...more }) };
}
export const on = (needs: Need[], as: 'separate' | 'same' = 'separate'): Connections => { const all: Connections = {}; for (const need of needs) (all[need.plugin] ??= { as, needs: {} }).needs[need.name] = digestOf(need); return all; };

/** Every row of every table of our own in one database, as text. */
export async function dumped(query: (sql: string) => Promise<{ rows: any[] }>): Promise<string> {
  const { rows } = await query("SELECT format('%I.%I', schemaname, tablename) AS t FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema') ORDER BY 1"), all: string[] = [];
  for (const { t } of rows) all.push(t, ...(await query(`SELECT to_jsonb(x)::text AS r FROM ${t} x`)).rows.map(r => r.r));
  return all.join('\n');
}
const files = (at: string): string[] => readdirSync(at, { withFileTypes: true }).flatMap(f => f.isDirectory() ? files(join(at, f.name)) : statSync(join(at, f.name)).isFile() ? [`${f.name}\n${readFileSync(join(at, f.name), 'latin1')}`] : []);
/** Looks for values in what is kept and what was said: both databases, both private folders and whatever else there is. One that can’t be read, or has nothing in it, wasn’t looked through, and that fails. */
export async function nowhere(w: BridgeWorld, values: string[], said: { [what: string]: string }, admin?: Pool) {
  const pool = admin ?? adminPool(w.database), all: { [what: string]: string } = { ...said, 'the folders': files(w.root).join('\n') };
  try { all['the admin’s database'] = await dumped(sql => pool.query(sql)); } finally { if (!admin) await pool.end(); }
  const there = (await w.top.query('SELECT datname FROM pg_database')).rows.map(r => r.datname);
  for (const stage of STAGES) if (there.includes(`wiblet_${stage}`)) all[`the database of ${stage}`] = await dumped(sql => w.top.query(sql, `wiblet_${stage}`));
  for (const what of ['the folders', 'the admin’s database', ...STAGES.filter(s => there.includes(`wiblet_${s}`)).map(s => `the database of ${s}`)]) assert.ok(all[what]!.length > 100, `${what} has something to look through`);
  for (const [what, text] of Object.entries(all)) for (const value of values) assert.ok(!text.includes(value) && !holds(Buffer.from(text), Buffer.from(value)), `${what} has a value in it`);
  return all;
}
export const printOf = (w: BridgeWorld, stage: Stage) => sealingFile.read(w.lives(stage))!;
