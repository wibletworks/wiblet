// One stage's Bridge, or three: its real programs in processes of their own, a real PostgreSQL for it and another for the admin.
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client, type Pool } from 'pg';
import { peerFile, STAGES, type Reach, type Stage } from '../../bridge/src/folder.ts';
import type { Server } from '../../bridge/src/keeper.ts';
import { asking } from '../../../internal/bridge/link.ts';
import { standing, type Bridges } from '../src/bridge.ts';
import { compose, localState, startDatabase, type State } from '../src/checkout.ts';
import { adminPool, draftsPool, setUp, type DatabaseSettings } from '../src/database.ts';
import { setUpPublishing } from '../src/releases/setup.ts';

export const here = (path: string) => fileURLToPath(new URL(path, import.meta.url)), wait = (ms: number) => new Promise(r => setTimeout(r, ms));
export async function until(what: string, is: () => Promise<boolean> | boolean) { for (let n = 0; n < 200; n++) { if (await is()) return; await wait(50); } assert.fail(`never: ${what}`); }
export const as = async (reach: Reach, other: Partial<Reach> = {}) => { const c = new Client({ ...reach, ...other }); c.on('error', () => {}); await c.connect(); return c; };

export async function bridgeWorld() {
  const root = mkdtempSync(join(tmpdir(), 'wb-')), admins = (stage: string) => join(root, 'admin', stage), lives = (stage: string) => join(root, 'live', stage);
  const [sockets, fronts] = ['', '-front'].map(x => Object.fromEntries(STAGES.map(s => [s, join(root, `${s}${x}.sock`)]))) as [Record<Stage, string>, Record<Stage, string>];
  const bridges: Bridges = { folder: join(root, 'admin'), sockets, every: 100, fresh: 1 }, programs = new Set<ChildProcess>();

  const [adminState, bridgeState]: State[] = [await localState(here('../../../.wiblet-local/test/')), await localState(here('../../../.wiblet-local/test-bridge/'))] as const;
  startDatabase(adminState!); startDatabase(bridgeState!);
  const database: DatabaseSettings = { ...adminState!.database, database: `bridge_${Date.now()}` };
  const first = adminPool(adminState!.database); try { await first.query(`CREATE DATABASE ${database.database}`); } finally { await first.end(); }
  await setUp(database, adminState!.secret); await setUpPublishing(database); await setUpPublishing(database);
  const pool: Pool = draftsPool(database), server: Server = { host: '127.0.0.1', port: bridgeState!.database.port, password: bridgeState!.database.adminPassword };

  /** `program` is another than the real one, with what it is told. */
  async function live(stage: Stage, program = '../../bridge/src/main.ts', env: Record<string, string> = {}) {
    const child = spawn(process.execPath, [here(program), stage, lives(stage), sockets[stage], fronts[stage]], { stdio: ['ignore', 'pipe', 'pipe', 'ipc'], env: { PATH: process.env.PATH, ...env } });
    programs.add(child); let said = ''; child.stdout!.on('data', d => { said += d; }); child.stderr!.on('data', d => { said += d; });
    await until(`${stage} runs`, () => /runs/.test(said) || child.exitCode !== null); assert.equal(child.exitCode, null, said);
    return { child, said: () => said, async stop(signal: NodeJS.Signals = 'SIGTERM') { if (child.exitCode === null && !child.signalCode) { const gone = once(child, 'exit'); child.kill(signal); await gone; } programs.delete(child); } };
  }
  /** As the server’s administrator, on a connection of its own, because some tests stop the server. */
  const top = { async query(sql: string, database = 'postgres') { const c = new Client({ ...server, user: 'postgres', database }); c.on('error', () => {}); await c.connect(); try { return await c.query(sql); } finally { await c.end(); } } };
  for (const stage of STAGES) await top.query(`DROP DATABASE IF EXISTS wiblet_${stage} WITH (FORCE)`);
  return {
    root, admins, lives, sockets, fronts, bridges, database, pool, server, live, top, bridgeState: bridgeState!,
    now: async (stage: Stage) => (await standing(pool, bridges, stage)).now,
    /** As the one who is paired. */
    ask: (stage: Stage) => { const peer = peerFile.read(admins(stage))!; return asking(sockets[stage], { ...peer, bridge: peer.bridge! }); },
    /** What becomes of everything in one stage’s database, and its folder, when a volume is put back or lost. */
    dropped: async (stage: Stage) => { await top.query(`DROP DATABASE wiblet_${stage} WITH (FORCE)`); },
    async stop() { for (const child of programs) child.kill('SIGKILL'); await pool.end(); rmSync(root, { recursive: true, force: true }); compose(bridgeState!, 'stop', 'db'); },
  };
}
export type BridgeWorld = Awaited<ReturnType<typeof bridgeWorld>>;
