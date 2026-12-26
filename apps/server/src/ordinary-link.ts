// How the admin asks a paired Test stage about ordinary plugins, and what it remembers of their decisions.
import { isDeepStrictEqual as same } from 'node:util';
import { peerFile } from '../../bridge/src/folder.ts';
import type { Look } from '../../bridge/src/ordinary/host.ts';
import { asking, Refusal } from '../../../internal/bridge/link.ts';
import { CALL, signedDecision, type Scope } from '../../../internal/plugin/ordinary.mts';
import { follow, inOrder, keepFence, newFence, readFence, type Fence } from '../../../internal/plugin/ordinary-fence.mts';

export interface Paired {
  scope: Scope;
  /** The admin's folder for this stage, and where its Bridge listens. */
  folder: string; socket: string;
  /** Aborted when the pairing is lost, or whoever this is for. */
  signal: AbortSignal;
}

export function ordinaryLink({ folder, socket, signal, ...given }: Paired) {
  const scope = structuredClone(given.scope);
  /** `asked` is called once the question is about to leave. Before that, nothing happened. */
  async function ask<T>(question: object, asked = () => {}): Promise<T> {
    const peer = peerFile.read(folder);
    if (signal.aborted || scope.stage !== 'test' || peer?.stage !== 'test' || !peer.bridge || peer.name !== scope.database || peer.epoch !== scope.epoch)
      throw new Refusal('plugin-owner', 'The pairing with Test changed.');
    asked();
    const got = await asking(socket, { stage: 'test', epoch: peer.epoch, key: peer.key, bridge: peer.bridge })<T>(CALL, question, 15_000);
    // Not a refusal: by now it may have happened.
    if (signal.aborted || !same(peerFile.read(folder), peer)) throw new Error('the pairing with Test changed meanwhile');
    return got;
  }
  /** What is on Test, if its record goes on from what the admin saw last. Call it in turn. */
  async function seen(): Promise<{ look: Look; fence: Fence }> {
    const kept = readFence(folder), known = kept ?? newFence(scope.database), steps: Look['steps'] = []; let look: Look, fence: Fence | null = null;
    do {
      look = await ask<Look>({ do: 'list', since: known.number + steps.length });
      steps.push(...look.steps);
    } while (look.steps.length && known.number + steps.length < look.at.number);
    try {
      for (const { message, signature, spki } of steps) signedDecision(message, signature, spki);
      if (kept || look.at.number === 0) fence = follow(known, scope.database, look.at, steps);
    } catch { /* A step that nobody signed. */ }
    if (!fence) throw new Refusal('plugin-restored', 'Test’s record of plugins isn’t the one that was here before. All plugins stay closed.');
    if (!same(kept, fence)) keepFence(folder, fence);
    return { look, fence };
  }
  return { ask, seen, inTurn: <T>(run: () => Promise<T>) => inOrder(folder, run) };
}
