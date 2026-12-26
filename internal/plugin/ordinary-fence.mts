// What one side remembers of a stage's plugin decisions outside that stage's database. The Bridge and the admin each keep one, in their own
// private folder. So a database that was put back from an earlier copy is noticed, and a withdrawal it no longer knows still counts.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { keepPrivate, Stop } from '../bridge/private.ts';
import { readDecision } from './ordinary.mts';

/** One signed decision, as the stage keeps it, with the key that counted then. */
export type Step = { message: string; signature: string; spki: string };
/** How far a stage's record goes. Each decision is worked into the next `head`, so no two different records have the same one. */
export type Point = { number: number; head: string; binding: number };
export type Fence = Point & { format: 1; database: string;
  /** Plugins with a decision that may or may not have been kept. Closed until that is known. */ doubt: string[];
  /** Every `id@version` that was ever withdrawn here. */ withdrawn: string[] };

export const START = '0'.repeat(64);
export const next = (head: string, message: string, signature: string) => createHash('sha256').update(`${head}\n${message}\n${signature}`).digest('hex');
const file = (folder: string) => join(folder, 'plugins-seen.json');

export function readFence(folder: string): Fence | null {
  let text: string;
  try { text = readFileSync(file(folder), 'utf8'); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error; }
  try {
    const f = JSON.parse(text);
    if (f?.format === 1 && Number.isSafeInteger(f.number) && f.number >= 0 && /^[0-9a-f]{64}$/.test(f.head) && Number.isSafeInteger(f.binding) && typeof f.database === 'string' &&
      [f.doubt, f.withdrawn].every(list => Array.isArray(list) && list.every(item => typeof item === 'string'))) return f;
  } catch { /* Said below. */ }
  throw new Stop('What is remembered of this stage’s plugins is damaged. Nothing was changed.');
}
export const keepFence = (folder: string, fence: Fence) => keepPrivate(file(folder), JSON.stringify(fence, null, 2) + '\n', true);
export const newFence = (database: string): Fence => ({ format: 1, database, number: 0, head: START, binding: 0, doubt: [], withdrawn: [] });

/** What is remembered, brought up to `now` by the decisions in between, or null if the stage's record doesn't go on from it. Check the signatures first. */
export function follow(fence: Fence, database: string, now: Point, steps: readonly Step[]): Fence | null {
  if (fence.database !== database || now.binding < fence.binding || now.number !== fence.number + steps.length) return null;
  let { head } = fence; const doubt = new Set(fence.doubt), withdrawn = new Set(fence.withdrawn);
  for (const { message, signature } of steps) {
    const d = readDecision(message);
    head = next(head, message, signature); doubt.delete(d.id);
    if (d.action === 'withdraw') withdrawn.add(`${d.id}@${d.version}`);
  }
  return head === now.head ? { ...fence, ...now, doubt: [...doubt], withdrawn: [...withdrawn] } : null;
}

/** Before a decision is sent, because its answer may never come. Until it is known, its plugin is closed and a withdrawal counts. */
export function expecting(fence: Fence, message: string): Fence {
  const { id, version, action } = readDecision(message), add = (list: string[], item: string) => [...new Set([...list, item])];
  return { ...fence, doubt: add(fence.doubt, id), withdrawn: action === 'withdraw' ? add(fence.withdrawn, `${id}@${version}`) : fence.withdrawn };
}
export const closed = (fence: Fence, { id, version }: { id: string; version: string }) => fence.doubt.includes(id) || fence.withdrawn.includes(`${id}@${version}`);

const busy = new Map<string, Promise<unknown>>();
/** One at a time for each folder. One process uses a folder. */
export function inOrder<T>(folder: string, run: () => Promise<T>): Promise<T> {
  const mine = (busy.get(folder) ?? Promise.resolve()).then(run, run), settled = mine.catch(() => {});
  busy.set(folder, settled);
  void settled.then(() => { if (busy.get(folder) === settled) busy.delete(folder); });
  return mine;
}
