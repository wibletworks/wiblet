import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { newPair, type Pair } from '../../../internal/bridge/link.ts';
import { keepPrivate, secret, Stop } from '../../../internal/bridge/private.ts';
import type { SealingPair } from '../../../internal/bridge/seal.ts';

// The files that make a Bridge this Bridge. They are never in a database, a backup or a release.

export const STAGES = ['dev', 'test', 'production'] as const;
export type Stage = (typeof STAGES)[number];

/** In a stage's own folder, from Keeper: how to get at its database, and which one that is. */
export interface Reach {
  format: 1; stage: Stage;
  /** The database has it inside as well. Another one there, or none, means that this isn't the database that was here. */
  name: string;
  /** It was finished once, so from now on a missing one is a lost one. */
  established: boolean;
  host: string; port: number; database: string; user: string; password: string;
}
/** In a stage's own folder, from Live: who it is, and who may ask it. */
export interface Self { format: 1; stage: Stage; epoch: number; key: Pair; /** The admin's public key, once paired. */ admin: string | null }
/** In the admin's folder: the other side of that. */
export interface Peer { format: 1; stage: Stage; epoch: number; key: Pair; /** The Bridge's public key and the name of its database, once paired. */ bridge: string | null; name: string | null }
export interface Token { format: 1; token: string }
/** In a stage's own folder, from Live: what opens the secrets that were sealed for it, and the installation they are for. */
export interface Sealing { format: 1; stage: Stage; installation: string | null; key: SealingPair }

function read<T>(file: string): T | null {
  let text: string;
  try { text = readFileSync(file, 'utf8'); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error; }
  try { const found = JSON.parse(text); if (found?.format === 1) return found as T; } catch { /* Said below. */ }
  throw new Stop(`${file} is damaged. Nothing was changed.`);
}
const file = <T extends { format: 1 }>(name: (dir: string) => string) => ({
  read: (dir: string) => read<T>(name(dir)),
  keep: (dir: string, what: T, replace = false) => { mkdirSync(dir, { recursive: true, mode: 0o700 }); keepPrivate(name(dir), JSON.stringify(what, null, 2) + '\n', replace); },
  drop: (dir: string) => rmSync(name(dir), { force: true }),
  /** What is there, or this from now on. If two do this at once, both get the first one’s. */
  first(dir: string, make: () => T): T {
    const there = read<T>(name(dir));
    if (there) return there;
    try { const made = make(); this.keep(dir, made); return made; } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; return read<T>(name(dir))!; }
  },
});
export const reachFile = file<Reach>(dir => join(dir, 'database.json')), selfFile = file<Self>(dir => join(dir, 'bridge.json')), tokenFile = file<Token>(dir => join(dir, 'pairing.json')), sealingFile = file<Sealing>(dir => join(dir, 'secrets.json'));
/** For the admin, one folder for each stage. */
export const peerFile = file<Peer>(dir => join(dir, 'bridge.json'));

export const newSelf = (stage: Stage): Self => ({ format: 1, stage, epoch: 1, key: newPair(), admin: null });
export const newPeer = (stage: Stage): Peer => ({ format: 1, stage, epoch: 1, key: newPair(), bridge: null, name: null });
export const newReach = (stage: Stage, at: { host: string; port: number }): Reach => ({ format: 1, stage, name: randomUUID(), established: false, ...at, database: `wiblet_${stage}`, user: `wiblet_${stage}_live`, password: secret() });

/**
 * On one computer the two find each other by themselves: both folders get the same single-use token, once. If either side has been paired,
 * neither gets another. An emptied folder is then a lost Bridge or a lost admin, and a person says what happens.
 */
export function introduce(admins: string, lives: string): 'introduced' | 'known' {
  if (peerFile.read(admins)?.bridge || selfFile.read(lives)?.admin) return 'known';
  const mine = tokenFile.first(admins, () => ({ format: 1, token: secret() }));
  if (tokenFile.read(lives)?.token !== mine.token) tokenFile.keep(lives, mine, true);
  return 'introduced';
}
