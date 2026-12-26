import type { Value } from '../../../../internal/persistence/gateway.ts';

/** Historical attribution survives expiry, revocation and owner loss. Only
 * compare identities here. Never use a historical sponsor as authorisation. */
export async function contributed(value: Value, site: string, reviewer: string, actors: readonly string[]) {
  if (actors.includes(reviewer)) return true;
  const rows = await value(`SELECT coalesce(json_agg(json_build_array(d.actor, d.sponsor)), '[]')
    FROM drafts.delegations d WHERE d.site=$1 AND d.actor IN
      (SELECT jsonb_array_elements_text($2::jsonb))`, [site, JSON.stringify([reviewer,...actors])]);
  const links: unknown = JSON.parse(rows ?? 'null');
  if (!Array.isArray(links) || !links.every(pair => Array.isArray(pair) && pair.length === 2 &&
      pair.every(id => typeof id === 'string' && id.length > 0))) throw Error('Missing contributor identity');
  const roots = new Map<string, string>(links);
  const principal = (id: string) => roots.get(id) ?? id;
  return actors.some(actor => principal(actor) === principal(reviewer));
}

import { ownerLineage } from '../owner-lineage.ts';

/** Test mount only. Require the current root, not merely the original sponsor.
 * Actual permission, grant expiry, independent review and field visibility
 * remain with the ordinary release gateway. Never use this as an actor ID. */
export async function testOwnerSponsor(value: Value, site:string, actor:string) {
  const human=await value(`SELECT d.sponsor FROM drafts.delegations d JOIN drafts.agent_reaches r USING(actor)
    WHERE d.actor=$1 AND d.site=$2 AND r.owner_v1 AND installation.site()=$2`,[actor,site]);
  if (!human || !await ownerLineage(value,site,human,actor)) return null;
  return human;
}
