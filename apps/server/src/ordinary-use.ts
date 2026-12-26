// Uses a plugin that is on. A person's page and an agent's tool call this same function, so both get the same check.
import { isDeepStrictEqual as same } from 'node:util';
import type { Proof, Proven } from '../../bridge/src/ordinary/host.ts';
import type { Answer, Who } from '../../bridge/src/ordinary/operate.ts';
import { Refusal } from '../../../internal/bridge/link.ts';
import { areaOf, signedDecision } from '../../../internal/plugin/ordinary.mts';
import { closed } from '../../../internal/plugin/ordinary-fence.mts';
import { ordinaryLink, type Paired } from './ordinary-link.ts';

/** Runs `use` with who asks and what they may do now, from their own session or key, and holds that access until it is done. Throws if they have none. */
export type Caller = <T>(use: (who: Who) => Promise<T>) => Promise<T>;

/** The question for one plugin that is on, after its record was held against what is remembered outside Test. */
async function asked(link: ReturnType<typeof ordinaryLink>, id: string, who: Who, request: string) {
  const { look: { at, plugins }, fence } = await link.inTurn(() => link.seen()), here = plugins.find(plugin => plugin.id === id);
  if (!here?.ready || closed(fence, here)) throw new Refusal('plugin-closed', 'This plugin isn’t on for this stage.');
  return { at, here, question: { id, instance: here.instance, revision: here.revision, at, who, request } };
}
export function ordinaryUse(paired: Paired, caller: Caller) {
  const link = ordinaryLink(paired);
  /** `request` is the exact text `{"operation":"guestbook.browse","input":{…}}`. A change has a key of its own: send the same text again if no answer comes. */
  return (id: string, request: string): Promise<Answer> => caller(async who => link.ask<Answer>({ do: 'use', ...(await asked(link, id, who, request)).question }));
}

/** What one page would be read under, without any record. `page` then reads exactly that. Everything that Test says about itself is checked here again. */
export async function ordinaryLook(paired: Paired & { ownerSpki: string; /** The management server, which Test never is. */ system: string }, id: string, who: Who, request: string) {
  const { scope, ownerSpki, system: management } = paired, link = ordinaryLink(paired), { at, here, question } = await asked(link, id, who, request);
  const proof = await link.ask<Proof>({ do: 'inspect', ...question }), { message, signature, system, login } = proof;
  const d = signedDecision(message, signature, ownerSpki), { operation, input } = JSON.parse(request) as { operation: string; input: { columns: string[] } };
  const { publisher, version, digest, instance, revision, allows } = here, columns = [...input.columns], is = (value: unknown, wanted: unknown) => {
    if (!same(value, wanted)) throw new Refusal('plugin-closed', 'What Test answered isn’t what the owner allowed.');
  };
  is(Object.keys(proof).sort(), ['login', 'message', 'signature', 'system']);
  is([d.installation, d.site, d.stage, d.database, d.epoch, d.owner], [scope.installation, scope.site, 'test', scope.database, scope.epoch, scope.owner]);
  is([d.action, d.publisher, d.id, d.version, d.digest, d.revision + 1, d.allows], ['turn-on', publisher, id, version, digest, revision, allows]);
  is([login, /^\d+$/.test(system), system === management, allows.includes(operation)], [areaOf(scope.database, instance), true, false, true]);
  return {
    facts: { operation, columns, at, plugin: { publisher, id, version, digest, instance, revision, allows: [...allows] },
      decision: { once: d.once, layout: d.layout!, revision: d.revision, message, signature, spki: ownerSpki }, test: { system, login }, management },
    /** Refused if anything changed since the look. */
    async page() {
      const { page, ...again } = await link.ask<Proven>({ do: 'read', ...question });
      is(again, proof);
      // Nothing but the columns that were asked for, and Test already refused any that this one may not see.
      for (const row of page.rows) is([Object.keys(row).sort(), Object.keys(row.values).sort()], [['ref', 'values', 'version'], [...columns].sort()]);
      return { rows: page.rows, more: page.more };
    },
  };
}
