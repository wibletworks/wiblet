import { existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { Pool, PoolClient } from 'pg';
import { newPeer, peerFile, tokenFile, STAGES, type Peer, type Stage } from '../../bridge/src/folder.ts';
import type { Policy, Status } from '../../bridge/src/live.ts';
import { asking, NoAnswer, post, proof, proves, Refusal } from '../../../internal/bridge/link.ts';
import { Stop } from '../../../internal/bridge/private.ts';

/** The admin’s side of each stage’s Bridge. It asks. No Bridge knows how to reach the admin. */
export interface Bridges {
  /** Private, with a folder for each stage. */
  folder: string;
  /** Where each stage’s Live answers. */
  sockets: { [stage in Stage]?: string };
  /** For how many seconds what is open stays so without the admin, and how often in milliseconds it is said again. */
  fresh?: number;
  every?: number;
  /** Which forms are open on a stage now. Asked before each time it is said. If it can’t say, nothing is said, and what was open runs out. Read it with this connection. */
  open?: (stage: Stage, client: PoolClient) => Promise<Policy['open']>;
}
export interface Standing {
  stage: Stage;
  is: Status['state']
    /** Nothing answers there. */
    | 'absent'
    /** Never paired, and there is no token to do it with. */
    | 'unpaired'
    /** What answers isn’t the one this admin is paired with. */
    | 'stranger'
    /** It has heard from a later state of this admin’s database. */
    | 'older';
  why: string;
  policy: number;
}

/** What one stage’s Bridge is now, after pairing with it if that can still be done. Nothing is opened. */
export async function standing(pool: Pool, { folder, sockets }: Bridges, stage: Stage): Promise<{ now: Standing; ask?: ReturnType<typeof asking> }> {
  const dir = join(folder, stage), socket = sockets[stage], say = (is: Standing['is'], why: string, policy = 0) => ({ now: { stage, is, why, policy } });
  if (!socket || !existsSync(socket)) return say('absent', 'its live side isn’t running');
  try {
    const peer = await pair(socket, dir);
    if (peer === null) return say('new', 'it isn’t ready to be paired yet');
    if (!peer) return say('unpaired', 'the two have never been paired');
    const ask = asking(socket, { ...peer, bridge: peer.bridge! }), status = await ask<Status>('status');
    tokenFile.drop(dir); // Both sides have it now.
    if (status.state !== 'ready') return say(status.state, status.why, status.policy);
    if (status.name !== peer.name) return say('lost', 'another database is in its place', status.policy);
    // After its answer. Before it, one that goes out meanwhile would look like one from the future.
    const known = (await pool.query('SELECT number, kept FROM bridges.policies WHERE stage = $1', [stage])).rows[0], number = Number(known?.number ?? 0), kept = Number(known?.kept ?? 0);
    if (status.policy > number) return say('older', 'it has heard from this Wiblet later than this Wiblet remembers, so this database was put back from an earlier copy', status.policy);
    // One that was kept meanwhile isn’t missing, so ask once more before saying so.
    if (status.policy < kept && (await ask<Status>('status')).policy < kept) return say('lost', 'its database was put back from an earlier copy', status.policy);
    return { ...say('ready', '', status.policy), ask };
  } catch (error) {
    if (error instanceof Stop) return say('away', error.message); // One of its files is damaged.
    if (error instanceof Refusal) return say(error.refused === 'pairing' ? 'stranger' : error.refused === 'lost' || error.refused === 'new' ? error.refused : 'away', error.message);
    if (error instanceof NoAnswer) return say(/isn’t this Bridge|answers something else/.test(error.message) ? 'stranger' : 'absent', error.message);
    throw error;
  }
}
/** Who the admin is to one Bridge. They pair here if there is a token to do it with. `false` without one, and null if the Bridge isn’t ready for it. */
export async function pair(socket: string, dir: string): Promise<Peer | false | null> {
  if (peerFile.read(dir)?.bridge) return peerFile.read(dir)!;
  const token = tokenFile.read(dir)?.token;
  if (!token) return false;
  let peer = peerFile.first(dir, () => newPeer(basename(dir) as Stage));
  const admin = peer.key.public, said = await post(socket, '/pair', JSON.stringify({ admin, proof: proof(token, 'admin', { stage: peer.stage, admin }) }));
  if (said.status === 503) return null;
  if (said.status !== 200) throw new NoAnswer('what answers isn’t this Bridge');
  const { proof: given, ...bridge } = JSON.parse(said.text) as { stage: Stage; bridge: string; epoch: number; name: string; proof: string };
  if (bridge.stage !== peer.stage || !proves(given, proof(token, 'bridge', { ...bridge, admin }))) throw new NoAnswer('what answers isn’t this Bridge');
  peerFile.keep(dir, peer = { ...peer, epoch: bridge.epoch, bridge: bridge.bridge, name: bridge.name }, true);
  return peer;
}

/** An operator has looked at who may do what and which forms are open, and says that this database counts from now on. */
export async function goOnFrom(pool: Pool, bridges: Bridges, stage: Stage): Promise<Standing> {
  const { now } = await standing(pool, bridges, stage);
  if (now.is === 'older') await pool.query('INSERT INTO bridges.policies (stage, number) VALUES ($1, $2) ON CONFLICT (stage) DO UPDATE SET number = greatest(policies.number, excluded.number)', [stage, now.policy]);
  return now;
}

/** While the server runs: tells each Bridge what visitors may do, again and again. If it stops, that runs out by itself. */
export function keepBridges(pool: Pool, bridges: Bridges) {
  const { fresh = 30, every = 10_000, open = async () => ({}) } = bridges, stop = new AbortController(), last = new Map<Stage, Standing>();
  /** The number first, which holds its row until what is open has been read. So of two at once, the higher number never has the older reading. */
  async function counted(stage: Stage): Promise<{ number: number; opened: Policy['open'] }> {
    const client = await pool.connect(); let broken = true;
    try {
      await client.query('BEGIN');
      const { rows: [next] } = await client.query('INSERT INTO bridges.policies AS p (stage, number) VALUES ($1, 1) ON CONFLICT (stage) DO UPDATE SET number = p.number + 1 RETURNING number', [stage]);
      const opened = await open(stage, client);
      await client.query('COMMIT'); broken = false; return { number: Number(next.number), opened };
    } finally { client.release(broken); }
  }
  async function round(stage: Stage): Promise<Standing> {
    const { now, ask } = await standing(pool, bridges, stage);
    if (!ask) return now;
    const { number, opened } = await counted(stage);
    await ask('policy.publish', { number, fresh, open: opened } satisfies Policy);
    await pool.query('UPDATE bridges.policies SET kept = greatest(kept, $2) WHERE stage = $1', [stage, number]);
    return { ...now, policy: number };
  }
  const work = Promise.all(STAGES.map(async stage => {
    while (!stop.signal.aborted) {
      const now = await round(stage).catch((error): Standing => ({ stage, is: 'away', why: error instanceof Refusal ? error.message : `it couldn’t be told what is open (${String(error?.code ?? error?.message).slice(0, 80)})`, policy: 0 }));
      // Once, not at every round. One that isn’t there is only worth a word if it was.
      const before = last.get(stage); last.set(stage, now);
      if (now.is !== before?.is && !(now.is === 'absent' && !before) && now.is !== 'new') console[now.is === 'ready' ? 'log' : 'error'](`Bridge of ${stage}: ${now.is === 'ready' ? 'here' : `${now.is}, ${now.why}`}`);
      await delay(every, undefined, { signal: stop.signal }).catch(() => {});
    }
  }));
  return { now: () => [...last.values()], async stop() { stop.abort(); await work; } };
}
