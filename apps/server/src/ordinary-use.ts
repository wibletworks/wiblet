// Uses a plugin that is on. A person's page and an agent's tool call this same function, so both get the same check.
import type { Answer, Who } from '../../bridge/src/ordinary/operate.ts';
import { Refusal } from '../../../internal/bridge/link.ts';
import { closed } from '../../../internal/plugin/ordinary-fence.mts';
import { ordinaryLink, type Paired } from './ordinary-link.ts';

/** Runs `use` with who asks and what they may do now, from their own session or key, and holds that access until it is done. Throws if they have none. */
export type Caller = <T>(use: (who: Who) => Promise<T>) => Promise<T>;

export function ordinaryUse(paired: Paired, caller: Caller) {
  const link = ordinaryLink(paired);
  /** `request` is the exact text `{"operation":"guestbook.browse","input":{…}}`. A change has a key of its own: send the same text again if no answer comes. */
  return (id: string, request: string): Promise<Answer> => caller(async who => {
    const { look: { at, plugins }, fence } = await link.inTurn(() => link.seen()), here = plugins.find(plugin => plugin.id === id);
    if (!here?.ready || closed(fence, here)) throw new Refusal('plugin-closed', 'This plugin isn’t on for this stage.');
    return link.ask<Answer>({ do: 'use', id, instance: here.instance, revision: here.revision, at, who, request });
  });
}
