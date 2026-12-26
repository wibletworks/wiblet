// How the admin asks a paired Test stage about ordinary plugins, and what it remembers of their decisions.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual as same } from 'node:util';
import { peerFile } from '../../bridge/src/folder.ts';
import type { Look } from '../../bridge/src/ordinary/host.ts';
import { asking, Refusal } from '../../../internal/bridge/link.ts';
import { keepPrivate, Stop } from '../../../internal/bridge/private.ts';
import { CALL, readDecision, signedDecision, type Scope } from '../../../internal/plugin/ordinary.mts';
import { follow, inOrder, keepFence, newFence, readFence, type Fence } from '../../../internal/plugin/ordinary-fence.mts';

export interface Paired {
  scope: Scope;
  /** The admin's folder for this stage, and where its Bridge listens. */
  folder: string; socket: string;
  /** Aborted when the pairing is lost, or whoever this is for. */
  signal: AbortSignal;
  /** Kept apart from Test and both private folders, so that putting all three back is noticed. `ordinaryTest` always gives it. */
  witness?: Witness;
}
export interface Witness {
  /** What it knows, or null before the first look. `turn` counts the owner's changes to who may use what. */
  read(): Promise<{ fence: Fence; turn: number } | null>;
  /** Goes forward only. False if this isn't further than what it knows. */
  keep(fence: Fence): Promise<boolean>;
}
const turnFile = (folder: string) => join(folder, 'plugins-turn.json');
function readTurn(folder: string, database: string): number {
  let text: string;
  try { text = readFileSync(turnFile(folder), 'utf8'); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 0; throw error; }
  try { const f = JSON.parse(text); if (f?.format === 1 && f.database === database && Number.isSafeInteger(f.turn) && f.turn >= 0) return f.turn; } catch { /* Said below. */ }
  throw new Stop('What is remembered of who may use this stage’s plugins is damaged. Nothing was changed.');
}

export function ordinaryLink({ folder, socket, signal, witness, ...given }: Paired) {
  const scope = structuredClone(given.scope);
  /** `asked` is called once the question is about to leave. Before that, nothing happened. */
  async function ask<T>(question: object, asked: () => void | Promise<void> = () => {}): Promise<T> {
    const peer = peerFile.read(folder);
    if (signal.aborted || scope.stage !== 'test' || peer?.stage !== 'test' || !peer.bridge || peer.name !== scope.database || peer.epoch !== scope.epoch)
      throw new Refusal('plugin-owner', 'The pairing with Test changed.');
    await asked();
    const got = await asking(socket, { stage: 'test', epoch: peer.epoch, key: peer.key, bridge: peer.bridge })<T>(CALL, question, 15_000);
    // Not a refusal: by now it may have happened.
    if (signal.aborted || !same(peerFile.read(folder), peer)) throw new Error('the pairing with Test changed meanwhile');
    return got;
  }
  /** Keeps this in both places outside Test. The one that can refuse goes first. */
  async function remember(fence: Fence): Promise<void> {
    if (witness && !await witness.keep(fence)) throw restored();
    keepFence(folder, fence);
  }
  const restored = () => new Refusal('plugin-restored', 'Test’s record of plugins isn’t the one that was here before. All plugins stay closed.');
  const paused = () => new Refusal('plugin-paused', 'The management database went back in time, so an ended permission could count again. An owner has to renew who may use plugins.');
  function keepTurn(turn: number) {
    if (turn > readTurn(folder, scope.database)) keepPrivate(turnFile(folder), JSON.stringify({ format: 1, database: scope.database, turn }) + '\n', true);
  }
  /** Before and after a change to who may use what. It asks nothing of Test, so a plugin can also be stopped while Test is away. */
  async function steady(): Promise<void> {
    const turn = readTurn(folder, scope.database), now = (await witness?.read())?.turn ?? 0;
    if (now < turn) throw paused();
    keepTurn(now);
  }
  /** What is on Test, if its record goes on from what the admin and the witness saw last. Call it in turn. `renewing` is only for after `renew_plugins`. */
  async function seen(renewing = false): Promise<{ look: Look; fence: Fence }> {
    const kept = readFence(folder), turn = witness ? readTurn(folder, scope.database) : 0, mark = witness ? await witness.read() : null;
    const known = [kept, mark?.fence].filter(fence => !!fence), from = known.length ? Math.min(...known.map(fence => fence.number)) : 0, steps: Look['steps'] = [];
    let look: Look, fences: (Fence | null)[] = [], strange = false;
    do {
      look = await ask<Look>({ do: 'list', since: from + steps.length });
      steps.push(...look.steps);
    } while (look.steps.length && from + steps.length < look.at.number);
    try {
      for (const { message, signature, spki } of steps) signedDecision(message, signature, spki);
      if (look.at.number === 0 || kept && (mark || !witness)) fences = (known.length ? known : [newFence(scope.database)]).map(fence => follow(fence, scope.database, look.at, steps.slice(fence.number - from)));
      // Each decision is written down before it is sent. So one that the witness never heard of means that the witness itself was put back.
      strange = !!mark && steps.slice(mark.fence.number - from).some(({ message }) => !mark.fence.doubt.includes(readDecision(message).id));
    } catch { fences = []; /* A step that nobody signed. */ }
    if (!fences.length || fences.includes(null)) throw restored();
    if (witness && !renewing && (strange || (mark?.turn ?? 0) < turn))
      throw paused();
    const both = fences as Fence[], every = (field: 'doubt' | 'withdrawn') => [...new Set(both.flatMap(fence => fence[field]))], fence = { ...both[0]!, doubt: every('doubt'), withdrawn: every('withdrawn') };
    if (witness ? !same(kept, fence) || !same(mark?.fence, fence) : !same(kept, fence)) await remember(fence);
    if (mark) keepTurn(mark.turn);
    return { look, fence };
  }
  return { ask, seen, remember, steady, /** The last turn that this folder saw. */ turn: () => readTurn(folder, scope.database), inTurn: <T>(run: () => Promise<T>) => inOrder(folder, run) };
}
